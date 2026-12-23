// Copia só os arquivos do site para publico/. Nada além disso vai para a internet.
import { cpSync, mkdirSync, rmSync } from 'node:fs';

rmSync('publico', { recursive: true, force: true });
mkdirSync('publico');
for (const nome of ['index.html', 'css', 'js']) cpSync(nome, `publico/${nome}`, { recursive: true });
