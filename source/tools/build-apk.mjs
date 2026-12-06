import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const android = join(root, 'android');
const windows = process.platform === 'win32';
const wrapper = windows ? 'gradlew.bat' : './gradlew';
const capacitor = join(root, 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor');
const apk = join(android, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${args.join(' ')} zakończyło się błędem (${result.signal || result.status}).`);
  }
}

function npm(...args) {
  run(process.execPath, [process.env.npm_execpath, ...args]);
}

try {
  if (Number(process.versions.node.split('.')[0]) < 22) {
    throw new Error('Zainstaluj Node.js 22 lub nowszy.');
  }

  const exists = existsSync(android);
  if (exists && !existsSync(join(android, wrapper))) {
    throw new Error('Katalog android już istnieje, ale brakuje w nim skryptu Gradle. Użyj kompletnego projektu Androida.');
  }

  const androidPackage = join(root, 'node_modules', '@capacitor', 'android', 'package.json');
  if (!existsSync(capacitor) || !existsSync(androidPackage)) npm('ci', '--include=dev');
  npm('run', 'build');
  run(process.execPath, [capacitor, exists ? 'sync' : 'add', 'android']);

  if (windows) run(process.env.ComSpec || 'cmd.exe', ['/d', '/c', wrapper, ':app:assembleDebug'], android);
  else run(wrapper, [':app:assembleDebug'], android);

  if (!existsSync(apk)) throw new Error(`Gradle skończył pracę, ale brakuje pliku ${apk}.`);
  console.log(`\nGotowy APK: ${apk}`);
} catch (error) {
  console.error(`\nNie udało się zbudować APK. ${error.message}`);
  process.exitCode = 1;
}
