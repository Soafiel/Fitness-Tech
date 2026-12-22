import { expect, it } from "vitest";
import { validNickname } from "./nickname";

it.each(["Ala", "Żuk_12", "Marek.03", "Ł".repeat(20)])("akceptuje nick %s", nickname => {
    expect(validNickname(nickname)).toBe(true);
});

it.each(["ab", "a".repeat(21), "3abc", ".abc", "Ala_", "ala..ma", "a._b", "A B", "a&b"])("odrzuca nick %s", nickname => {
    expect(validNickname(nickname)).toBe(false);
});
