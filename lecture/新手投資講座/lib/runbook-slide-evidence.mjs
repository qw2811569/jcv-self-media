import assert from 'node:assert/strict';
import {parse, parseFragment} from 'parse5';

const attr = (node, name) => node.attrs?.find(a => a.name === name)?.value;
const cls = (node, name) => (attr(node,'class') ?? '').split(/\s+/).includes(name);
const norm = value => String(value).replace(/\s+/g,' ').trim();
const text = node => node.nodeName === '#text' ? node.value : (node.childNodes ?? []).map(text).join('');
const select = (root, predicate) => {const result=[]; const walk=n=>{if(predicate(n))result.push(n);for(const child of n.childNodes??[])walk(child);};walk(root);return result;};
const element = (root, tag, name) => select(root,n=>n.tagName===tag && (!name||cls(n,name)));
const words = node => norm(text(node));
const useful = value => value.length >= 2 && !/^(?:[—–\-\s]+|未定|待補|無|N\/A)$/i.test(value);
const authoredSlides = section => [
  ...(Array.isArray(section.slide) ? section.slide : []),
  ...(section.reviewSlide ? [section.reviewSlide] : []),
];
const generatedTitles = new Set(['產業地圖後：優先研究名單', '20個方向：同一把尺的完整排行']);

// Reads actual print and deck DOM independently; does not call/import generator.
export function verifyRunbookSlideEvidence({master, deckHtml, printHtml}) {
  const deck=element(parse(deckHtml),'section','slide');
  assert.ok(deck.length>0,'No actual classroom slide DOM');
  const titles=deck.map((node,i)=>{const h=element(node,'h2')[0];assert.ok(h&&useful(words(h)),`Deck page ${i+1} missing title`);return words(h);});
  const sections=master.sections;
  assert.ok(Array.isArray(sections)&&sections.length>0,'No master sections');
  assert.equal(new Set(sections.map(x=>x.id)).size,sections.length,'Duplicate master section IDs');
  assert.equal(new Set(sections.map(x=>norm(x.title))).size,sections.length,'Duplicate master section titles');
  const print=parse(printHtml);
  const articles=element(print,'article','seg');
  const cards=articles.map(node=>{
    const h=element(node,'h2')[0];assert.ok(h,'Print section missing title');
    const title=norm((h.childNodes??[]).filter(n=>!cls(n,'rng')).map(text).join(''));
    return {node,title};
  });
  const used=new Set();let previous=0;const sectionResults=[];
  for(const section of sections) {
    const matches=cards.filter(c=>c.title===norm(section.title));
    assert.equal(matches.length,1,`Section ${section.id}: expected one print section`);
    const card=matches[0].node;
    const first=element(card,'p','first');
    assert.equal(first.length,1,`Section ${section.id}: opener missing`);
    assert.ok(useful(words(first[0]).replace(/^第一句[:：]/,'')),`Section ${section.id}: opener empty`);
    const pace=element(card,'p','pace');
    assert.equal(pace.length,1,`Section ${section.id}: reference time missing`);
    assert.ok(words(pace[0]).includes('參考'),`Section ${section.id}: time must be reference`);
    assert.ok(useful(norm(section.time)),`Section ${section.id}: master reference time missing`);
    assert.ok(words(pace[0]).includes(norm(section.time)),`Section ${section.id}: reference time differs from master`);
    const rows=element(card,'tr').filter(r=>element(r,'td','pg').length);
    const authored = authoredSlides(section);
    const generated = section.id === 'sectors'
      ? rows.filter(row => generatedTitles.has(words(element(row, 'td', 'tt')[0]))).length
      : 0;
    const count=authored.length + generated;
    assert.ok(count>0,`Section ${section.id}: no authored slides`);
    assert.equal(rows.length,count,`Section ${section.id}: missing/extra printed slide`);
    const numbers=[];
    rows.forEach((row,i)=>{
      const pg=element(row,'td','pg');const title=element(row,'td','tt');const cue=element(row,'td','kk');
      assert.equal(pg.length,1,`Section ${section.id}: page cell missing`);
      const match=/^p(\d+)$/.exec(words(pg[0]));assert.ok(match,`Section ${section.id}: invalid page number`);
      const n=Number(match[1]);assert.ok(n>=1&&n<=deck.length,`Invalid deck page ${n}`);
      assert.ok(!used.has(n),`Duplicate printed page ${n}`);
      assert.ok(n>previous,`Printed page ${n} out of order`);
      if(numbers.length)assert.equal(n,numbers.at(-1)+1,`Section ${section.id}: page gap`);
      assert.equal(title.length,1,`Page ${n}: title cell missing`);
      assert.equal(words(title[0]),titles[n-1],`Page ${n}: title differs from actual classroom DOM`);
      assert.equal(cue.length,1,`Page ${n}: cue cell missing`);
      assert.ok(useful(words(cue[0])),`Page ${n}: empty/placeholder cue`);
      const authoredSlide=authored[i];
      const html=authoredSlide == null ? '' : typeof authoredSlide==='string' ? authoredSlide : authoredSlide.html??'';
      const keys=select(parseFragment(html),x=>cls(x,'story-keys'));
      for(const keyGroup of keys) for(const span of element(keyGroup,'span')) {
        const key=words(span);if(key)assert.ok(words(cue[0]).includes(key),`Page ${n}: authored cue missing: ${key}`);
      }
      used.add(n);numbers.push(n);previous=n;
    });
    sectionResults.push({id:section.id,reference_time:section.time,pages:numbers,opener_present:true,cues_present:rows.length});
  }
  // Front agenda is generated navigation; every other actual slide must have
  // a printed section landing (no fixed 46/10/11 thresholds).
  const contentPages=deck.flatMap((node,i)=>cls(node,'lay-agenda')?[]:[i+1]);
  assert.deepEqual([...used].sort((a,b)=>a-b),contentPages,'Actual content slide lacks a printed section landing');
  return {result:'PASS',deck_slides:deck.length,master_sections:sections.length,section_slides:used.size,sections:sectionResults,
    claim:'Actual print DOM matches actual deck page numbers/titles; each master section has an opener and reference time, each section slide has non-placeholder cues. No timing/rehearsal/projector claim.'};
}
