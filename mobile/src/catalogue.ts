import { Asset } from "expo-asset";
import { File } from "expo-file-system";

export async function localCatalogue() {
    const asset = Asset.fromModule(require("../../web/public/data/produkty-pl.tsv"));
    await asset.downloadAsync();
    if (!asset.localUri) throw new Error("Nie udało się pobrać katalogu. Sprawdź połączenie z Expo.");
    return new File(asset.localUri).text();
}
