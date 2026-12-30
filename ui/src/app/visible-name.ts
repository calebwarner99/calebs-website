/** The same rule as the backend's, for which spaces that take no width are blank too. */
export function isVisibleName(text: string): boolean {
  return /[^\p{Z}\p{Cc}\p{Cf}]/u.test(text);
}
