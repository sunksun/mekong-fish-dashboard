/** Legacy entry point: regenerate the entire consistent Gold set from its frozen snapshot.
 * Never update B alone from live data while A/C/D retain another cutoff.
 * node scripts/regen-gold-answers-b.mjs [--snapshot path] [--dry]
 */
import { spawnSync } from 'node:child_process';
const args = process.argv.slice(2);
for (const [flag, expected] of [['--from','2026-01-01'],['--until','2026-11-26']]) {
  const i=args.indexOf(flag);
  if(i>=0){
    if(args[i+1]!==expected)throw new Error(`${flag} does not match the frozen Gold snapshot. Export and audit a new complete snapshot first.`);
    args.splice(i,2);
  }
}
const result=spawnSync(process.execPath,['scripts/build-evaluation-gold.mjs',...args],{stdio:'inherit'});
if(result.error)throw result.error;
process.exitCode=result.status??1;
