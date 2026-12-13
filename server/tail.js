import fs from 'node:fs';

const CHUNK = 64 * 1024;

// Returns the last n non-empty lines of a file, reading backwards from the end
// so a long log is not read whole on every page load. With end, only the bytes
// before that position are read.
export function lastLines(file, n, end) {
  if (n <= 0) return [];
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return []; }
  try {
    const size = fs.fstatSync(fd).size;
    let position = end === undefined ? size : Math.min(end, size);
    let text = '';
    let lines = [];
    while (position > 0) {
      const length = Math.min(CHUNK, position);
      position -= length;
      const buf = Buffer.alloc(length);
      fs.readSync(fd, buf, 0, length, position);
      // Joining bytes before decoding keeps a character split across chunks whole.
      text = Buffer.concat([buf, Buffer.from(text, 'latin1')]).toString('latin1');
      lines = text.split('\n').filter(line => line.trim());
      // The first line may be cut off until the read reaches the file start.
      if (lines.length > n) break;
    }
    return lines.slice(-n).map(line => Buffer.from(line, 'latin1').toString('utf8'));
  } finally {
    fs.closeSync(fd);
  }
}
