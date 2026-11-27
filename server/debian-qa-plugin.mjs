import { readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createGigaCoworkPlugin } from './embedded-plugin.mjs';

const config = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'r7-ai-assistant-host', 'qa-code');
export function createDebianQaPlugin({ codeFile = config, port = 47849 } = {}) {
  return {
    id: 'r7-ai-assistant-debian-qa',
    async server(context, options) {
      const info = await stat(codeFile);
      if (!info.isFile() || (process.platform !== 'win32' && (info.mode & 0o077))) {
        throw Error('Установите права 600 на qa-code');
      }
      const qaCode = (await readFile(codeFile, 'utf8')).trim();
      if (!/^[A-Za-z0-9_-]{16,128}$/.test(qaCode)) throw Error('В qa-code нужен код из 16–128 букв, цифр, дефисов или подчёркиваний');
      const modelFile = join(dirname(codeFile), 'host-model.json');
      return createGigaCoworkPlugin({ port, qaCode }).server(context, { ...options, modelFile });
    }
  };
}
export default createDebianQaPlugin();
