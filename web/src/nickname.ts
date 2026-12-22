const letters = "a-zA-ZąćęłńóśźżĄĆĘŁŃÓŚŹŻ";
const pattern = new RegExp("^[" + letters + "][" + letters + "0-9]*(?:[._][" + letters + "0-9]+)*$");

export function validNickname(value: string) {
    return value.length >= 3 && value.length <= 20 && pattern.test(value);
}
