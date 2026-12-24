import { CameraView, useCameraPermissions } from "expo-camera";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { useRef, useState } from "react";
import { Image, Modal, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Client } from "./client";
import { decimal, localDay, portion, type Meal, type Portion } from "./model";
import { Button, Field, Label, Page, Section, styles, Toggle, useColors } from "./ui";

const categories = { breakfast: "Śniadanie", brunch: "Drugie śniadanie", lunch: "Obiad", snack: "Przekąska", dinner: "Kolacja" };
const macros = { calories: "kcal", protein: "Białko (g)", carbs: "Węglowodany (g)", fat: "Tłuszcz (g)" };
type Key = keyof typeof macros;
const keys = Object.keys(macros) as Key[];
type Props = {
    client: Client;
    meals: Meal[];
    ai: boolean;
    busy: boolean;
    save: (meal: Meal) => Promise<void>;
    run: (action: () => Promise<void>) => void;
};

async function capture(camera: CameraView) {
    const photo = await camera.takePictureAsync({ quality: 0.8 });
    let result: string | undefined;
    try {
        const size = photo.width > photo.height ? { width: Math.min(1100, photo.width) } : { height: Math.min(1100, photo.height) };
        const frame = await ImageManipulator.manipulate(photo.uri).resize(size).renderAsync();
        const reduced = await frame.saveAsync({ compress: 0.72, format: SaveFormat.JPEG, base64: true });
        result = reduced.uri;
        if (!reduced.base64 || reduced.base64.length > 2000000) throw new Error("Zdjęcie jest za duże.");
        return reduced.base64;
    } finally {
        for (const uri of [photo.uri, result]) {
            if (uri) {
                const file = new File(uri);
                if (file.exists) file.delete();
            }
        }
    }
}

export function Meals({ client, meals, ai, busy, save, run }: Props) {
    const c = useColors();
    const [mode, setMode] = useState<"barcode" | "ai">();
    const [permission, request] = useCameraPermissions();
    const scanner = useRef<CameraView>(null);
    const scanned = useRef(false);
    const [code, setCode] = useState("");
    const [results, setResults] = useState<Portion[]>();
    const [photo, setPhoto] = useState("");
    const [consent, setConsent] = useState(false);
    const [item, setItem] = useState<Portion>();
    const [source, setSource] = useState<Meal["source"]>("manual");
    const [name, setName] = useState("");
    const [grams, setGrams] = useState("100");
    const [category, setCategory] = useState("breakfast");
    const [values, setValues] = useState({ calories: "", protein: "", carbs: "", fat: "" });

    function fill(product?: Portion, type: Meal["source"] = "manual") {
        setSource(type);
        setName(product?.name || "");
        setItem(product);
        setGrams(String(product?.grams || 100));
        setValues({
            calories: String(product?.calories ?? ""), protein: String(product?.protein ?? ""),
            carbs: String(product?.carbs ?? ""), fat: String(product?.fat ?? "")
        });
        setPhoto("");
        setCode("");
        setResults(undefined);
        setConsent(false);
    }

    function resize(value: string) {
        setGrams(value);
        if (!item || !/^\d{1,5}([.,]\d{1,2})?$/.test(value)) return;
        const weight = Number(value.replace(",", "."));
        if (weight < 1 || weight > 10000) return;
        const amounts = portion(item, weight);
        setValues({
            calories: String(amounts.calories), protein: String(amounts.protein ?? ""),
            carbs: String(amounts.carbs ?? ""), fat: String(amounts.fat ?? "")
        });
    }

    function lookup(value: string) {
        setMode(undefined);
        run(async () => fill(await client.barcode(value.trim()), "barcode"));
    }

    function camera(next: "barcode" | "ai") {
        run(async () => {
            if (!permission?.granted && !(await request()).granted) throw new Error("Zezwól na aparat w ustawieniach telefonu.");
            scanned.current = false;
            setMode(next);
        });
    }

    async function submit() {
        const weight = decimal(grams, 1, 10000);
        const nutrient = (key: Key) => values[key].trim() ? decimal(values[key], 0, 10000) : null;
        const meal: Meal = {
            ...(item && portion(item, weight)), name: name.trim(), grams: weight,
            calories: decimal(values.calories, 0, 50000), protein: nutrient("protein"), fat: nutrient("fat"), carbs: nutrient("carbs"),
            category, source, eatenAt: new Date().toTimeString().slice(0, 5), day: localDay(), unit: item?.unit || "g"
        };
        await save(meal);
        fill();
    }

    return <Page>
        <Label kind="title">Posiłki</Label>
        {mode && <Modal onRequestClose={() => setMode(undefined)}>
            <SafeAreaView style={{ flex: 1, padding: 18, gap: 16, backgroundColor: c.bg }}>
                <Label kind="section">{mode === "ai" ? "Zdjęcie posiłku" : "Skieruj aparat na kod"}</Label>
                <CameraView ref={scanner} style={styles.main} facing="back" onMountError={() => setMode(undefined)}
                    barcodeScannerSettings={{ barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e", "itf14"] }}
                    onBarcodeScanned={mode === "barcode" ? ({ data }) => {
                        if (scanned.current) return;
                        scanned.current = true;
                        lookup(data);
                    } : undefined} />
                {mode === "ai" && <Button primary label="Zrób zdjęcie" disabled={busy} onPress={() => run(async () => {
                    if (!scanner.current) return;
                    setPhoto(await capture(scanner.current));
                    setConsent(false);
                    setMode(undefined);
                })} />}
                <Button label="Wróć" onPress={() => setMode(undefined)} disabled={busy} />
            </SafeAreaView>
        </Modal>}
        {client.hasCatalogue && <Section title="Baza produktów">
            <Button label="Skanuj kod kreskowy" primary disabled={busy} onPress={() => camera("barcode")} />
            <View style={styles.row}>
                <View style={styles.main}>
                    <Field label="Nazwa, marka lub kod" value={code} onChangeText={value => {
                        setCode(value);
                        setResults(undefined);
                    }} maxLength={80} />
                </View>
                <Button label="Szukaj" disabled={busy || code.trim().length < 2} onPress={() => {
                    if (/^\d+$/.test(code.trim())) lookup(code);
                    else run(async () => setResults(await client.products(code)));
                }} />
            </View>
            {results?.map(product => <Button key={product.barcode} label={product.name + " · " + product.calories + " kcal / 100 " + product.unit}
                onPress={() => fill(product, "catalog")} />)}
            {results?.length === 0 && <Label kind="muted">Brak produktu. Spróbuj podać kod lub wpisz posiłek ręcznie.</Label>}
            <Label kind="muted">Katalog PL · Open Food Facts i Feed Me · ODbL. {client.base
                ? "Gdy brakuje produktu, kod trafi do Open Food Facts."
                : "Kod sprawdzamy tylko w katalogu na telefonie."}</Label>
            {ai && !photo && <Button label="Zdjęcie posiłku do analizy AI" disabled={busy} onPress={() => camera("ai")} />}
            {ai && !!photo && <>
                <Image accessibilityLabel="Zdjęcie przed wysłaniem" source={{ uri: "data:image/jpeg;base64," + photo }}
                    resizeMode="contain" style={{ height: 190 }} />
                <Label>AI może błędnie oszacować porcję, kalorie i makroskładniki. Sprawdź wynik przed zapisem.</Label>
                <Toggle label="Zgadzam się na wysłanie tego zdjęcia do OpenAI." value={consent} change={setConsent} />
                <Button label={busy ? "Poczekaj…" : "Wyślij do analizy"} primary disabled={busy || !consent}
                    onPress={() => run(async () => fill(await client.photo(photo), "ai"))} />
                <Button label="Usuń zdjęcie" disabled={busy} onPress={() => setPhoto("")} />
            </>}
        </Section>}
        <Section title={source === "manual" ? "Własny posiłek" : "Sprawdź porcję"}>
            {source === "ai" && <Label kind="accent">Szacunek AI. Sprawdź skład i popraw wartości.</Label>}
            <Field label="Nazwa posiłku" value={name} onChangeText={setName} maxLength={100} />
            <View style={[styles.row, { flexWrap: "wrap" }]}>
                {Object.entries(categories).map(([id, label]) => <Button key={id} label={label}
                    primary={category === id} onPress={() => setCategory(id)} />)}
            </View>
            <Field label={"Porcja (" + (item?.unit || "g") + ")"} keyboardType="decimal-pad" value={grams} onChangeText={resize} />
            <Label kind="muted">{item ? "Zmiana porcji przelicza wartości z odczytu." : "Wpisz wartości dla całej porcji."}</Label>
            {keys.map(key => <Field label={macros[key]} key={key} value={values[key]} keyboardType="decimal-pad"
                onChangeText={value => setValues(prev => ({ ...prev, [key]: value }))} />)}
            <Button label={busy ? "Poczekaj…" : "Dodaj posiłek"} primary disabled={busy || !name.trim() || !grams || !values.calories}
                onPress={() => run(submit)} />
            {item && <Button label="Wyczyść" onPress={() => fill()} />}
        </Section>
        <Section title="Zjedzone dzisiaj">
            {!meals.length && <Label kind="muted">Brak posiłków w tym dniu.</Label>}
            {meals.map((entry, index) => <View key={index}>
                <Label kind="bold">{entry.name} · {Math.round(entry.calories)} kcal</Label>
                <Label kind="muted">{categories[entry.category as keyof typeof categories] || "Posiłek"} {entry.eatenAt} · {entry.grams} {entry.unit || "g"}</Label>
            </View>)}
        </Section>
    </Page>;
}
