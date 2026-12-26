// node bot/hash-word.mjs <word>: prints what to add to site/js/words.mjs
import { hash, words } from '../site/js/common.mjs';
for (const w of process.argv.slice(2).flatMap(words)) console.log(hash(w));
