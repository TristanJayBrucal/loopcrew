import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// The production page uses a single module and a single stylesheet. Inline
// those locally built resources for a copy that also works over file://.
const read = path => readFile(join('dist', path), 'utf8')
let html = await read('index.html')
const script = html.match(/<script[^>]+src="([^"]+)"[^>]*><\/script>/)
const style = html.match(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"[^>]*>/)
if (!script || !style) throw new Error('Missing production entry or stylesheet')
const code = await read(script[1])
const css = await read(style[1])
const license = await readFile('node_modules/three/LICENSE', 'utf8')
html = html.replace(style[0], () => '<style>' + css + '</style>')
html = html.replace(script[0], () => '<!--\nThree.js\n' + license + '\n-->\n<script type="module">\n' +
  code.replace(/<\/script/gi, '<\\/script') + '\n</script>')
await writeFile('dist/LOOPCREW.html', html)
console.log('Created dist/LOOPCREW.html')
