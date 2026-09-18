import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const root=path.dirname(fileURLToPath(import.meta.url));
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const checklist=read('完整備課網站驗收/2026-09-18-最終清單複核.md');
const audit=read('完整備課原生網站-驗收紀錄.md');
const entry=read('9月20日-奎叔備課新版入口.md');
const index=read('9月20日資料使用索引.md');
const transfer=fs.readFileSync(path.resolve(root,'../../podcast/course-transfer-current.md'),'utf8');
const roadmap=fs.readFileSync(path.resolve(root,'../../podcast/industry-map-roadmap.md'),'utf8');
const wednesday=fs.readFileSync(path.resolve(root,'../../podcast/wednesday-artifact.md'),'utf8');
const tmp=path.resolve(root,'../../../../.tmp');
const numericRound=(prefix,n)=>Number((new RegExp(`^${prefix}\\d{8}-r(\\d+)$`).exec(n)||[])[1]||-1);
const rounds=fs.readdirSync(tmp).filter(n=>/^course-hub-\d{8}-r\d+$/.test(n)).sort((a,b)=>numericRound('course-hub-',b)-numericRound('course-hub-',a));
const round=rounds[0] || 'tracked-R17';
const trackedPublish=path.join(root,'完整備課網站驗收/2026-09-18-R17-VM-publish.log');
const publishLog=rounds.length ? fs.readFileSync(path.join(tmp,round,'vm-publish.log'),'utf8') : fs.readFileSync(trackedPublish,'utf8');
const publish=/PUBLISH_PASS \/var\/www\/invest-class-public\/releases\/([0-9a-f]{64}) rollback=\/var\/www\/invest-class-public\/releases\/([0-9a-f]{64})/.exec(publishLog);
if(!publish)throw new Error(`cannot parse current VM release from ${round}/vm-publish.log`);
const [,currentRelease,rollbackRelease]=publish;
const artifactDirs=fs.readdirSync(tmp).filter(n=>/^course-artifact-sync-\d{8}-r\d+$/.test(n)).sort((a,b)=>numericRound('course-artifact-sync-',b)-numericRound('course-artifact-sync-',a));
if(!artifactDirs.length)throw new Error('no native Artifact receipt round found');
const artifactRound=artifactDirs[0];
const receiptPath=path.join(tmp,artifactRound,'native-receipt.json');
const artifactReceipt=JSON.parse(fs.readFileSync(receiptPath,'utf8'));
if(String(artifactReceipt.status||'').startsWith('NOT_ATTEMPTED') || artifactReceipt.publish?.attempted===false) throw new Error('R17 Claude Artifact sync OPEN: current session has no Artifact publish/read tool; do not reuse the older Version 37 receipt');
const artifactVersion=artifactReceipt.publish?.version_id || artifactReceipt.artifact?.version_after_publish || artifactReceipt.version?.after;
const artifactLabel=artifactReceipt.publish?.round_version_label || artifactReceipt.artifact?.version_label_after_publish || artifactReceipt.version?.after_label;
const sourcePath=path.join(root,'奎叔完整備課-2026-09-15.html');
const sourceHash=sha(sourcePath);
const sourceBytes=fs.statSync(sourcePath).size;
if(!artifactLabel||!artifactVersion)throw new Error('native Artifact receipt has no version label/version id');
if(artifactReceipt.source?.sha256!==sourceHash||artifactReceipt.source?.bytes!==sourceBytes)throw new Error(`Artifact source receipt does not match current private page: ${artifactReceipt.source?.sha256}/${artifactReceipt.source?.bytes} vs ${sourceHash}/${sourceBytes}`);
const runAll=read('run-all-checks.mjs');
const expectedSteps=(runAll.match(/^ \['/gm)||[]).length;
if(!expectedSteps)throw new Error('cannot derive run-all step count');
const figureClaim=/私人(\d+)張、課後(\d+)張、投影(\d+)張/.exec(checklist);
const required=[
 ['checklist has 20 rows',(checklist.match(/^\| /gm)||[]).length>=21],
 ['checklist current gate matches run-all step count',checklist.includes('`run-all-checks.mjs` '+expectedSteps+'/'+expectedSteps)],
 ['checklist figure counts are 8/8/11',!!figureClaim&&figureClaim.slice(1).map(Number).join('/')==='8/8/11'],
 ['checklist records research threshold open',checklist.includes('40–50%')&&checklist.includes('未完成（研究門檻未達）')],
 ['checklist records physical checks and mobile emulation boundary',checklist.includes('現場、手機、跨帳號驗收')&&checklist.includes('**部分完成**')&&checklist.includes('390×844')&&checklist.includes('iPhone Safari')],
 ['VM current release parsed from live publish log',audit.includes(currentRelease)&&audit.includes(`${round}/vm-publish.log`)],
 ['Artifact current version is latest receipt',audit.includes(artifactVersion)&&audit.includes(`${artifactLabel}原生收據`)],
 ['candidate board includes English row',audit.includes('英業達2356')],
 ['entry and index point to current Artifact',entry.includes(artifactLabel)&&index.includes(artifactLabel)&&entry.includes(artifactVersion)],
 ['Podcast handoff points to current Artifact and 28 cards',transfer.includes(artifactLabel)&&transfer.includes('28張課後卡')],
 ['industry map and Wednesday handoff point to current Artifact',roadmap.includes(artifactLabel)&&wednesday.includes(artifactLabel)],
];
const failed=required.filter(([,ok])=>!ok).map(([name])=>name);
if(failed.length){console.error(JSON.stringify({result:'FAIL',failed,current_vm_release:currentRelease,rollback_release:rollbackRelease,vm_round:round,artifact:artifactLabel,artifact_round:artifactRound}));process.exit(1);}
console.log(JSON.stringify({result:'PASS',checks:required.length,rows:(checklist.match(/^\| /gm)||[]).length-1,current_vm_release:currentRelease,rollback_release:rollbackRelease,vm_round:round,artifact:artifactLabel,artifact_version:artifactVersion,artifact_round:artifactRound,source:{bytes:sourceBytes,sha256:sourceHash},open_boundaries:['research-40-50','human-rehearsal','projector','mobile','cross-account-viewer']},null,1));
