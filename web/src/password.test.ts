import { expect, it } from "vitest";
import { passwordRules } from "./password";

it.each(["Żółty-Kubek-482", "Mały#123", "Aa1😀abcd"])("akceptuje hasło %s", password => {
    expect(passwordRules(password).every(rule => rule.met)).toBe(true);
});

it.each(["Aa1!abc", "aa1!aaaaaaaaaaa", "AA1!AAAAAAAAAAA", "Aa!!aaaaaaaaaaa", "Aa1 aaaaaaaaaaa", "Aa1😀abc"])("odrzuca hasło %s", password => {
    expect(passwordRules(password).filter(rule => !rule.met)).toHaveLength(1);
});
