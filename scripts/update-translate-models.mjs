// Writes public/js/translate-models.js: where Mozilla keeps the language files that js/translate.js uses.
// Run it when a language no longer downloads, or to get newer files: node scripts/update-translate-models.mjs
import {writeFileSync} from 'node:fs';

const LANGUAGES = ['hi', 'bn', 'mr', 'ta', 'te', 'gu', 'kn', 'ml', 'ur', 'ar', 'es', 'fr', 'de', 'pt', 'it', 'ru', 'tr', 'id', 'vi', 'th', 'ja', 'ko', 'zh'];
const LIST = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json';

const {baseUrl, models} = await (await fetch(LIST)).json();
const found = {};
for (const pair of LANGUAGES.flatMap(code => [code + '-en', 'en-' + code])) {
    // The first ones are the best. Desktop files are larger than a phone needs.
    const model = models[pair]?.find(({releaseStatus}) => releaseStatus === 'Release' || releaseStatus === 'Release Android');
    if (!model) throw new Error('No files for ' + pair);
    const {model: words, vocab, srcVocab, trgVocab} = model.files;
    const files = [words, ...(vocab ? [vocab] : [srcVocab, trgVocab])].map(({path}) => path);
    const sizes = await Promise.all(files.map(async path => {
        const answer = await fetch(baseUrl + '/' + path, {method: 'HEAD', headers: {'Accept-Encoding': 'identity'}});
        const size = Number(answer.headers.get('Content-Length'));
        if (!answer.ok || !size) throw new Error(path + ': ' + answer.status);
        return size;
    }));
    const folder = files[0].slice(0, files[0].lastIndexOf('/') + 1);
    if (files.some(path => !path.startsWith(folder))) throw new Error('Files of ' + pair + ' are in different folders');
    found[pair] = {folder, files: files.map((path, i) => [path.slice(folder.length), sizes[i]])};
}
writeFileSync(new URL('../public/js/translate-models.js', import.meta.url), `// Written by scripts/update-translate-models.mjs. Mozilla's language files for Firefox, Mozilla Public License 2.0:
// https://github.com/mozilla/translations
// {pair: {folder, files: [[name, bytes to download]]}}. The first file is the model, the others are its words.
const RAJAN_MODELS_SITE = ${JSON.stringify(baseUrl + '/')};
const RAJAN_MODELS = {
${Object.entries(found).map(([pair, data]) => `    ${JSON.stringify(pair)}: ${JSON.stringify(data)}`).join(',\n')}
};
`);
console.log(Object.keys(found).length + ' pairs written.');
