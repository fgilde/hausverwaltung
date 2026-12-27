// Mindestlänge für neue Passwörter (bisher 6). Bestehende kürzere Passwörter gelten weiter,
// die Regel greift beim Setzen: Einrichtung, neue Benutzer, Mandanten, Zurücksetzen, eigene Änderung.
export const MIN_PASSWORD_LENGTH = 10;

export function passwordTooShort(password: string): boolean {
  return password.length < MIN_PASSWORD_LENGTH;
}
