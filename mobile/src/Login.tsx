import { fetch } from "expo/fetch";
import { useState } from "react";
import { Keyboard, Modal, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { createClient, Expired, type Action, type Challenge, type Client, type Prompt } from "./client";
import { localCatalogue } from "./catalogue";
import { base, expoGo, recover } from "./device";
import type { Account, GuestBatch, Settings } from "./model";
import { Button, Documents, Field, Label, Page, Section, Toggle, useColors, useTask } from "./ui";

type Check = { ticket: Challenge; action: Action; finish: (value?: string) => void };
export type Session = { client: Client; account?: Account; demo: boolean; remembered?: Settings };

export function useChallenge() {
    const [check, setCheck] = useState<Check>();
    const prompt: Prompt = (ticket, action) => new Promise((resolve, reject) => {
        Keyboard.dismiss();
        setCheck({
            ticket, action, finish: value => {
                setCheck(undefined);
                if (value) resolve(value);
                else reject(new Error("Nie ukończono weryfikacji."));
            }
        });
    });
    return { prompt, modal: check && <Captcha key={check.ticket.id} {...check} /> };
}

function Captcha({ ticket, action, finish }: Check) {
    const c = useColors();
    const [answer, setAnswer] = useState("");
    const page = base + "/mobile-captcha.html";
    const uri = page + "#action=" + action + "&id=" + encodeURIComponent(ticket.id) + "&site=" + encodeURIComponent(ticket.siteKey || "");
    return <Modal onRequestClose={() => finish()}>
        <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
            <Page>
                <Label kind="title">Weryfikacja</Label>
                {ticket.question ? <>
                    <Field label={ticket.question} value={answer} onChangeText={setAnswer} keyboardType="number-pad" autoFocus maxLength={5} />
                    <Button label="Potwierdź" primary disabled={!answer} onPress={() => finish(answer)} />
                </> : <View style={{ height: 245 }}>
                    <WebView source={{ uri }} incognito sharedCookiesEnabled={false} allowFileAccess={false}
                        onShouldStartLoadWithRequest={event => event.isTopFrame === false || event.url.split("#")[0] === page}
                        onError={() => finish()} onHttpError={() => finish()}
                        onMessage={({ nativeEvent }) => {
                            if (nativeEvent.url.split("#")[0] !== page) return;
                            try {
                                const data = JSON.parse(nativeEvent.data);
                                if (data.id === ticket.id && typeof data.token === "string") finish(data.token);
                            } catch {
                                finish();
                            }
                        }} />
                </View>}
                <Button label="Anuluj" onPress={() => finish()} />
            </Page>
        </SafeAreaView>
    </Modal>;
}

type Props = { enter: (session: Session) => void; prompt: Prompt; saved: Settings | null; forget: () => void; guest?: GuestBatch };

export function GuestRegistration({ guest, enter, back }: {
    guest: GuestBatch; enter: Props["enter"]; back: () => void;
}) {
    const c = useColors();
    const { modal, prompt } = useChallenge();
    return <Modal animationType="slide" onRequestClose={() => undefined}>
        <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
            <Login guest={guest} enter={enter} saved={null} forget={back} prompt={prompt} />
            {modal}
        </SafeAreaView>
    </Modal>;
}

export function Login({ enter, prompt, saved, forget, guest }: Props) {
    const [signup, setSignup] = useState(!!guest);
    const [acceptedVersion, setAcceptedVersion] = useState("");
    const [login, setLogin] = useState("");
    const [password, setPassword] = useState("");
    const [repeat, setRepeat] = useState("");
    const [nick, setNick] = useState("");
    const [code, setCode] = useState("");
    const [challenge, setChallenge] = useState("");
    const [terms, setTerms] = useState(false);
    const [health, setHealth] = useState(false);
    const [pending, setPending] = useState<{ client: Client; account: Account; version: string }>();
    const [api] = useState(() => createClient(base, fetch, prompt, "", expoGo ? localCatalogue : undefined));
    const { run, busy } = useTask(forget);

    async function open(client: Client, account: Account) {
        setPassword("");
        setRepeat("");
        setCode("");
        const version = acceptedVersion || await client.version();
        if (!client.session() || !account.workoutKey) throw new Expired();
        if (guest || account.consent !== version || account.terms !== version) setPending({ client, account, version });
        else enter({ client, account, demo: false, remembered: saved || undefined });
    }

    async function submit() {
        Keyboard.dismiss();
        if (challenge) await open(api, await api.verify(challenge, code.trim()));
        else if (signup) {
            if (repeat !== password) throw new Error("Hasła muszą być takie same.");
            const version = await api.version();
            const response = await api.register(login.trim(), nick.trim(), password, version);
            setAcceptedVersion(version);
            setChallenge(response.challenge);
            setRepeat("");
            setPassword("");
        } else await open(api, await api.login(login.trim(), password));
    }

    return <Page>
        <Label kind="title">{guest ? "Zapisz wpisy gościa" : "Fitness-Tech"}</Label>
        {guest && <Label>{base
            ? "Po potwierdzeniu e-maila i wyrażeniu zgody przeniesiemy wszystkie wpisy do nowego konta. Bieżący trening zapiszemy z czasem z chwili otwarcia tego okna."
            : "Rejestracja wymaga połączenia z serwerem. Wpisy pozostają w tej sesji do wyjścia lub ponownego uruchomienia aplikacji."}</Label>}
        {pending ? <Section title="Twój dziennik">
            <Documents base={base} />
            <Toggle label="Akceptuję regulamin." value={terms} change={setTerms} />
            <Toggle label="Wyraźnie zgadzam się na przetwarzanie danych zdrowotnych w celu prowadzenia dziennika i obliczeń."
                value={health} change={setHealth} />
            <Label kind="muted">Zgodę możesz wycofać w ustawieniach konta na stronie. Możesz też wybrać tryb gościa.</Label>
            <Button label={guest ? "Zapisz wpisy i otwórz dziennik" : "Otwórz dziennik"} primary disabled={busy || !terms || !health} onPress={() => run(async () => {
                const { client, account, version } = pending;
                await client.consent(version, guest && { ...guest, workoutKey: account.workoutKey });
                if (guest) enter({ client, account: { ...account, consent: version, terms: version }, demo: false });
                else await open(client, await client.current());
            })} />
            <Button label="Wróć" disabled={busy} onPress={() => {
                void pending.client.close();
                forget();
            }} />
        </Section> : saved ? <Section title="Zapisana sesja">
            <Button label="Odblokuj biometrią" primary disabled={busy} onPress={() => run(async () => {
                const client = createClient(base, fetch, prompt, await recover());
                await open(client, await client.current());
            })} />
            <Label kind="muted">Usunięcie sesji z telefonu czyści dane lokalne. Aby zakończyć sesję na serwerze, odblokuj konto i wybierz Wyloguj.</Label>
            <Button label="Usuń sesję z urządzenia" disabled={busy} onPress={forget} />
        </Section> : <>
            {base ? <Section title={challenge ? "Sprawdź pocztę" : signup ? "Załóż konto" : "Zaloguj się"}>
                {challenge ? <Field label="Kod z wiadomości e-mail" keyboardType="number-pad" autoComplete="one-time-code"
                    value={code} onChangeText={setCode} maxLength={6} /> : <>
                    <Field label={signup ? "E-mail" : "E-mail lub nick"} autoCapitalize="none" autoComplete={signup ? "email" : "username"}
                        keyboardType={signup ? "email-address" : "default"} value={login} onChangeText={setLogin} maxLength={254} />
                    {signup && <Field label="Nick (3 do 20 znaków)" autoCapitalize="none" value={nick} onChangeText={setNick} maxLength={20} />}
                    <Field label="Hasło" secureTextEntry autoComplete={signup ? "new-password" : "current-password"}
                        value={password} autoCapitalize="none" onChangeText={setPassword} />
                    {signup && <>
                        <Label kind="muted">Minimum 8 znaków, mała i wielka litera, cyfra oraz znak specjalny.</Label>
                        <Field label="Powtórz hasło" secureTextEntry autoComplete="new-password" autoCapitalize="none" value={repeat} onChangeText={setRepeat} />
                        <Toggle label="Akceptuję regulamin." value={terms} change={setTerms} />
                        <Documents base={base} />
                    </>}
                </>}
                <Button primary label={busy ? "Poczekaj…" : challenge ? "Potwierdź kod" : signup ? "Wyślij kod" : "Zaloguj się"}
                    disabled={busy || (challenge ? code.length !== 6 : !login.trim() || !password || (signup && (!terms || nick.trim().length < 3)))}
                    onPress={() => run(submit)} />
                {!guest && <Button small label={signup ? "Wróć do logowania" : "Załóż konto"} disabled={busy} onPress={() => {
                    setChallenge("");
                    setCode("");
                    setTerms(false);
                    setRepeat("");
                    setPassword("");
                    setAcceptedVersion("");
                    setSignup(!signup);
                }} />}
            </Section> : <Label kind="muted">{expoGo
                ? "Expo Go · Trenuj i dodawaj posiłki bez serwera. Logowanie wymaga adresu HTTPS w ustawieniach projektu."
                : "Po skonfigurowaniu adresu API będzie można zalogować się na swoje konto."}</Label>}
            {guest ? <Button label="Wróć do trybu gościa" disabled={busy} onPress={() => {
                void api.close();
                forget();
            }} /> : <Section>
                <Button label="Zacznij bez konta" disabled={busy} onPress={() => enter({ client: api, demo: false })} />
                <Label kind="muted">Wpisy gościa znikają po wyjściu z dziennika lub ponownym uruchomieniu aplikacji.</Label>
                <Button label="Zobacz demo z przykładowymi danymi" disabled={busy} onPress={() => enter({ client: api, demo: true })} />
            </Section>}
            {!signup && <Documents base={base} />}
        </>}
    </Page>;
}
