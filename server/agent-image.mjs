import { open, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, extname, sep } from 'node:path';

const limit = 6_000_000;
function inside(root, path) {
  const subpath = relative(root, path);
  return subpath !== '' && subpath !== '..' && !subpath.startsWith('..' + sep) && !isAbsolute(subpath);
}

export async function readAgentImage(input, directory, configuredRoots) {
  const path = resolve(directory, input);
  if (!/^\.(png|jpe?g)$/i.test(extname(path))) throw Error('Разрешены только файлы PNG и JPEG');
  if (process.platform === 'win32' && !/^[A-Za-z]:[\\/][^:]*$/.test(path)) throw Error('Требуется локальный путь к изображению');
  const roots = configuredRoots?.length ? configuredRoots : [directory];
  if (!roots.some(root => inside(resolve(root), path))) throw Error('Изображение находится вне разрешённого каталога');
  let handle;
  try {
    const actual = await realpath(path);
    const canonicalRoots = await Promise.all(roots.map(root => realpath(root)));
    if (!canonicalRoots.some(root => inside(root, actual))) throw Error('Изображение находится вне разрешённого каталога');
    handle = await open(actual, 'r');
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit) throw Error('Требуется обычный файл размером до 6 МБ');
    const bytes = Buffer.alloc(limit + 1);
    let bytesRead = 0;
    while (bytesRead < bytes.length) {
      const chunk = await handle.read(bytes, bytesRead, bytes.length - bytesRead, bytesRead);
      if (!chunk.bytesRead) break;
      bytesRead += chunk.bytesRead;
    }
    if (bytesRead > limit) throw Error('Изображение больше 6 МБ');
    const png = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const expectedPng = extname(actual).toLowerCase() === '.png';
    if (expectedPng ? !png : !jpeg) throw Error('Содержимое не соответствует формату PNG/JPEG');
    return 'data:image/' + (png ? 'png' : 'jpeg') + ';base64,' + bytes.subarray(0, bytesRead).toString('base64');
  } catch (error) {
    if (error.code) throw Error('Не удалось прочитать файл изображения');
    throw error;
  } finally {
    await handle?.close();
  }
}
