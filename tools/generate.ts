// Builds the generated heists. Run `npm run maps -- <tier>` once for each tier
// from 3 to 7, then `npm run maps` to write the game data and the test tapes.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { make, random, why, type Made, type Recipe } from './mapmaker.ts'

const COUNT = 20
const recipes: Record<number, Recipe> = {
  3: { rooms: [4, 5], clones: [2, 3], feature: ['patrol'], extra: [] },
  4: { rooms: [4, 5], clones: [2, 4], feature: ['sweep'], extra: ['patrol'] },
  5: { rooms: [5, 6], clones: [2, 4], feature: ['port'], extra: ['patrol', 'sweep'] },
  6: { rooms: [5, 6], clones: [3, 4], feature: ['belt'], extra: ['patrol', 'sweep', 'port'] },
  7: { rooms: [5, 6], clones: [4, 5], feature: [], extra: ['patrol', 'sweep', 'port', 'belt'] },
}
const names: Record<number, string> = {
  3: 'Quiet Steps,Shift Change,Second Beat,Blind Corner,Night Rounds,Footfall,Cold Trail,Back Hallway,Rubber Soles,Cat and Mouse,Long Shadow,Bad Timing,Walk the Line,Paper Badge,Loose Tile,Third Shift,Dead Air,Close Quarters,Slow Hands,Borrowed Keys',
  4: 'Red Eye,Wide Angle,Turning Point,Searchlight,Slow Pan,Blink Twice,Static,Ghost Frame,Out of Focus,Dark Room,Long Exposure,Lens Cap,Half Turn,Lost Footage,Shutter Speed,Afterimage,Smoke Screen,Freeze Frame,Tunnel Vision,Vanishing Act',
  5: 'Side Door,Two Places,Short Cut,Mirror Room,Loose Ends,Cross Town,Trap Street,Open Secret,Double Back,Dead Drop,Hidden Floor,Wrong Turn,Inside Out,False Wall,Skip Town,Phantom Exit,Split Second,Missing Link,Far Side,Folded Map',
  6: 'One Way,Assembly Line,No Return,Fast Lane,Moving Target,Heavy Freight,Night Cargo,Switchyard,Down the Line,Rush Order,Cold Storage,Loading Bay,Iron Current,Last Crate,Express Lane,Hard Bargain,Undertow,Chain of Custody,Heavy Traffic,Point of No Return',
  7: 'House of Cards,Perfect Crime,Full House,Iron Vault,Five Aces,Clockwork,Master Key,Crown Jewels,Royal Flush,Devil’s Bargain,Black Ledger,Glass Kingdom,Zero Hour,Burning Bridges,Midnight Oil,Grand Larceny,Empty Throne,The Big Score,Sleight of Hand,Curtain Call',
}
// Two short clues at most, led by whatever is newest in the map.
function hint(level: Made['level']) {
  const kinds = level.panels.map(p => p.kind), clues: string[] = []
  if (level.belts) clues.push('The belt is one way, so set everything up before you ride it.')
  if (level.ports) clues.push('Teleporters link pads of the same color.')
  if (level.cameras.some(c => c.sweep)) clues.push('Cross while the camera looks away.')
  if (level.guards.some(g => g.patrol)) clues.push('Learn the patrol, then slip in behind it.')
  if (kinds.includes('decoy')) clues.push('Time the decoy for the moment you need to pass.')
  if (kinds.includes('camera')) clues.push('Cut the camera feed just before you cross.')
  if (kinds.includes('timer')) clues.push('The timer opens the way only for a moment.')
  if (level.doors.some(d => d.needs.length > 1)) clues.push('Two lamps on a door need two signals at once.')
  if (kinds.includes('laser')) clues.push('One of your clones has to cut the laser.')
  return clues.slice(0, 2).join(' ')
}
const scratch = process.env.MAPS_TMP || '/tmp/loopcrew-maps'
mkdirSync(scratch, { recursive: true })
const weight = ({ level }: Made) => level.par!.clones * 3 + level.panels.length * 2 + level.doors.reduce((n, d) => n + d.needs.length, 0) +
  level.guards.length * 2 + level.cameras.length * 2 + (level.ports?.length ?? 0) + (level.belts ? 1 : 0) + level.par!.seconds / 8

const tier = Number(process.argv[2])
if (tier) {
  const made: Made[] = []
  const budget = Number(process.argv[3] || 300) * 1000, began = Date.now()
  let seed = tier * 1_000_000 + Number(process.argv[4] || 0) * 100_000
  while (Date.now() - began < budget) {
    const roll = random(seed++), recipe = recipes[tier]
    // Legend maps lead with one feature at random and may draw any of the others.
    const lead = recipe.feature.length ? recipe.feature : [recipe.extra[Math.floor(roll() * recipe.extra.length)]]
    const map = make({ ...recipe, feature: lead }, roll)
    if (!map) continue
    made.push(map)
    writeFileSync(`${scratch}/${tier}-${process.argv[4] || 0}.json`, JSON.stringify(made))
  }
  console.log(tier, 'tried', seed % 100_000, 'kept', made.length, JSON.stringify(why))
} else {
  const heists: string[] = [], tapes: string[] = []
  for (const t of [3, 4, 5, 6, 7]) {
    const pool: Made[] = []
    for (let part = 0; part < 9; part++) {
      try { pool.push(...JSON.parse(readFileSync(`${scratch}/${t}-${part}.json`, 'utf8'))) } catch { /* This part was not built. */ }
    }
    // Prefer the richest maps, and avoid near twins.
    pool.sort((a, b) => weight(b) - weight(a))
    const shapes = new Map<string, number>()
    const chosen: Made[] = []
    for (const most of [1, 2, 9]) for (const m of pool) {
      if (chosen.length >= COUNT || chosen.includes(m) || (shapes.get(m.shape) ?? 0) >= most) continue
      shapes.set(m.shape, (shapes.get(m.shape) ?? 0) + 1)
      chosen.push(m)
    }
    if (chosen.length < COUNT) throw new Error(`Tier ${t} has only ${chosen.length} maps`)
    chosen.sort((a, b) => weight(a) - weight(b)).forEach((m, i) => {
      const { name: _, tier: __, hint: ___, ...rest } = m.level
      heists.push('  ' + JSON.stringify({ name: names[t].split(',')[i], tier: t, hint: hint(m.level), ...rest }))
      // Runs of equal inputs are stored as input, count pairs.
      tapes.push('  ' + JSON.stringify(m.inputs.map(tape => tape.reduce<number[]>((runs, k) => {
        if (runs.length && runs[runs.length - 2] === k) runs[runs.length - 1]++
        else runs.push(k, 1)
        return runs
      }, []))))
    })
  }
  writeFileSync(new URL('../src/heists.ts', import.meta.url),
    "// Generated by tools/generate.ts. Edit the recipes there, not this file.\nimport type { Level } from './levels.ts'\n\nexport const heists = [\n" + heists.join(',\n') + '\n] as unknown as Level[]\n')
  writeFileSync(new URL('../tests/heists.json', import.meta.url), '[\n' + tapes.join(',\n') + '\n]\n')
  console.log('Wrote', heists.length, 'heists')
}
