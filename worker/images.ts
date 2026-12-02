/** Enforce the same JPEG bounds on the server as the studio's resize step. */
export function isBoundedJpeg(base64: string) {
  let data: string;
  try { data = atob(base64); } catch { return false; }
  const byte = (i: number) => data.charCodeAt(i);
  const word = (i: number) => byte(i)*256+byte(i+1);
  if (word(0) !== 0xffd8 || word(data.length-2) !== 0xffd9) return false;
  for (let i=2; i+4<data.length;) {
    if (byte(i++) !== 0xff) return false;
    while (byte(i) === 0xff) i++;
    const marker = byte(i++);
    const length = word(i);
    if (length < 2 || i+length > data.length) return false;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = word(i+3), width = word(i+5);
      return length >= 8 && width >= 1 && width <= 512 && height >= 1 && height <= 512;
    }
    if (marker >= 0xc3 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xcc) return false;
    if (marker === 0xda) return false;
    i += length;
  }
  return false;
}
