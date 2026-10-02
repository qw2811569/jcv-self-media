// Classroom-deck design module for 課堂投影（classroom.html）.
//
// Why this is a separate file: build-course-materials.mjs renders three
// surfaces from one CSS string, and the projector is the only one that is read
// from eight metres away. Keeping the projector's design here means every rule
// in it can carry the `body.deck` prefix as a structural fact rather than a
// discipline the next editor has to remember -- the reading page and the
// private prep page never load a `body.deck` element, so nothing here can reach
// them. `assertDeckScoped()` below turns that into an assertion.
//
// It owns three things and nothing else:
//   1. classifySlide()  -- picks a layout class from the *shape* of the slide
//                          (figure? causal chain? arithmetic? number ledger?).
//                          It never reads or rewrites the lesson's words.
//   2. annotateCopy()   -- adds a class to <p> elements that are arithmetic
//                          lines, so a worked valuation reads as a ladder
//                          instead of as four sentences. Attribute-only: the
//                          text between the tags is passed through untouched.
//   3. DECK_CSS         -- the pen-and-ink skin and the layouts themselves.
//
// The design brief: warm paper, black pen-and-ink, brick red used sparingly as
// annotation, generous white space. Sources and how they were traded off are
// recorded in .tmp/course-ranking-closure/design-review.md.

// ---------------------------------------------------------------- classifier

// A "figure" is what the master declares; a "chain" is the .flow rail the
// master already authors; the rest are read off the rendered copy.
const FLOW=/<div class="flow">/;
// A slide that carries a table is a matrix, not prose: it must never be put
// into text columns, and it needs its own type roles.
const TABLE=/<table[\s>]/;
// Numbers that carry information. A bare single digit is usually Q4 / Q3 / 六格,
// not a quantity, and counting those turned "八月營收上一階，公司說Q4優於Q3。"
// into an arithmetic line in the first draft of this rule.
const QUANTITY=/\d[\d,]*\.\d+|\d{2,}/g;
const OPERATOR=/[×÷＋−＝≈→]/;
// A URL is all quantity and no arithmetic; 34-80-207-76 alone reads as four.
const ADDRESS=/https?:|sslip|\.html/;
// A calendar date is three quantities that compute nothing.
const ISO_DATE=/\d{4}-\d{2}-\d{2}/g;
// A paragraph that is a URL plus at most a short lead-in ("全市場產業觀察表：") is
// something the room photographs, not something it reads.
const URL_LINE=/https?:\/\/\S+/;
const TAGS=/<[^>]*>/g;

const textOf=html=>String(html??'').replace(TAGS,'').replace(/&[a-z]+;|&#\d+;/g,'x').trim();

// One arithmetic line: short, and either two quantities or one quantity plus an
// operator. Length is the discriminator that keeps the number-dense *prose*
// slides (whose paragraphs run past 100 characters) out of the ladder styling.
export function isCalcLine(html){
 const text=textOf(html);
 if(!text||text.length>64||ADDRESS.test(text))return false;
 // Requiring an operator (or three quantities) is what separates "17.94 x 15倍
 // ≈ 269元" from "14:50回來，從公開網站算到股價。" and "9/15快照：20日動能前五"
 // -- both of which the two-quantity rule marked as arithmetic.
 const quantities=(text.replace(ISO_DATE,'').match(QUANTITY)||[]).length;
 return quantities>=3||(quantities>=1&&OPERATOR.test(text));
}

export function isLinkLine(html){
 const text=textOf(html);
 const url=URL_LINE.exec(text);
 return Boolean(url)&&text.length-url[0].length<=12;
}

// Only paragraphs at the top level of the copy are the master's prose. A <p>
// nested inside a structural block (a rail, a column, a table cell) is a field
// in a layout, and annotating it put a brick tick in the middle of the coverage
// rail. Depth is the property that separates them, not "does it contain a span".
const VOID=new Set(['br','hr','img','input','meta','link']);
const TAG=/<(\/?)([a-z][a-z0-9]*)\b([^>]*)>/gi;
export function topLevelParagraphs(copyHTML){
 const html=String(copyHTML??'');
 const out=[];let depth=0;let open=null;
 for(const m of html.matchAll(TAG)){
  const closing=m[1]==='/';const tag=m[2].toLowerCase();
  if(VOID.has(tag)||m[3].endsWith('/'))continue;
  if(!closing){
   if(tag==='p'&&depth===0)open={start:m.index,attrsEnd:m.index+m[0].length,attrs:m[3]};
   depth++;
  }else{
   depth--;
   if(tag==='p'&&depth===0&&open){
    out.push({start:open.start,end:m.index+m[0].length,attrs:open.attrs,inner:html.slice(open.attrsEnd,m.index)});
    open=null;
   }
  }
 }
 return out;
}

export function calcParagraphs(copyHTML){
 const paragraphs=topLevelParagraphs(copyHTML);
 return {total:paragraphs.length,calc:paragraphs.filter(x=>isCalcLine(x.inner)).length};
}

// Adds class="calc" to the arithmetic paragraphs. Attributes only: group 2 (the
// paragraph's own markup) is re-emitted byte for byte, so this cannot change a
// number, a qualifier, or a source the master states.
export function annotateCopy(copyHTML){
 const html=String(copyHTML??'');
 let out='';let cursor=0;
 for(const para of topLevelParagraphs(html)){
  const added=isLinkLine(para.inner)?'link-line':isCalcLine(para.inner)?'calc':'';
  if(!added)continue;
  const existing=/(^|\s)class="([^"]*)"/.exec(para.attrs||'');
  const rest=existing?(para.attrs||'').replace(existing[0],''):(para.attrs||'');
  const classes=(existing?existing[2]+' ':'')+added;
  out+=html.slice(cursor,para.start)+'<p class="'+classes+'"'+rest+'>'+para.inner+'</p>';
  cursor=para.end;
 }
 return out+html.slice(cursor);
}

// Layout is chosen from structure, in the order the room reads it:
//   agenda    -- the run sheet. One slide, its own grammar.
//   brief     -- an illustration *and* a causal chain compete for the same
//                slide; the copy column gets the width, the drawing flexes.
//   chain     -- a causal chain is the argument; it goes full width and the
//                statements underneath sit in two text columns on a wide frame.
//   spec      -- an illustration plus a short argument: the product page.
//   calc      -- a worked valuation; the arithmetic is the content.
//   ledger    -- three or more percentages being compared. Two columns, a drawn
//                rule between them; this is the layout that buys back the
//                vertical space those slides do not have at 1280x720.
//   statement -- one short thought. Large type, and the rest is paper.
//   note      -- everything else keeps the plain reading column.
export function classifySlide({copyHTML,hasFigure,index}){
 const copy=String(copyHTML??'');
 const text=textOf(copy);
 const flow=FLOW.test(copy);
 const matrix=TABLE.test(copy);
 const percents=(text.match(/%/g)||[]).length;
 const {total,calc}=calcParagraphs(copy);
 const ladder=index!==0&&calc>=2&&total>0&&calc/total>=0.4;
 let layout;
 if(index===0)layout='lay-agenda';
 else if(hasFigure&&(flow||/<div class="industry-roles">/.test(copy)))layout='lay-brief';
 else if(flow)layout='lay-chain';
 else if(matrix)layout='lay-matrix';
 else if(hasFigure)layout='lay-spec';
 else if(percents>=3)layout='lay-ledger';
 else if(ladder)layout='lay-calc';
 else if(text.length<=60)layout='lay-statement';
 else layout='lay-note';
 return layout+(ladder?' has-calc':'');
}

// ---------------------------------------------------------------------- skin

// Every selector below starts at `body.deck`. after-class.html and the private
// prep page never carry that class, so this whole block is inert on them.
export const DECK_CSS=`
body.deck{--paper:#f4eee1;--soft:#ece5d5;--line:#d6ccb6;--ink:#191712;--muted:#6d6555;--sub:#6d6555;--green:#191712;--wine:#9e4527;--clay:#9e4527;--brick:#9e4527;--rule:rgba(25,23,18,.16);--rule-soft:rgba(25,23,18,.09)}
body.deck{background:var(--paper)}
/* Shell: main is exactly one viewport tall, so the slide can hand its leftover
   height to whichever element should absorb it instead of leaving a band of
   unused paper under the copy. */
body.deck main{max-width:min(1680px,97vw);min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;padding:12px clamp(18px,2.2vw,48px) 8px}
/* The masthead was three stacked rows on every slide. One baseline-aligned row
   returns roughly 30px to each slide, which is what pays for the rule under
   every heading below. 截至-date stays on the slide either way. */
body.deck header{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px clamp(12px,1.4vw,22px);border-bottom:1px solid var(--rule);padding:0 0 7px;margin:0 0 10px;flex:0 0 auto}
body.deck header .eyebrow{font-size:12px;letter-spacing:.08em;text-transform:none;color:var(--brick)}
body.deck header h1{font-size:clamp(15px,1.25vw,19px);font-weight:600;margin:0;letter-spacing:.02em}
body.deck header .meta{font-size:12px;color:var(--muted)}
body.deck .slide{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;padding:2px 0 0}
body.deck .slide>.meta{flex:0 0 auto;font-size:12px;letter-spacing:.1em;color:var(--muted)}
body.deck .slide h2{flex:0 0 auto;font-family:"Noto Serif TC","Songti TC",Georgia,"Times New Roman",serif;font-weight:600;letter-spacing:.015em;line-height:1.3;margin:4px 0 0}
body.deck .slide h2::after{content:"";display:block;width:42px;height:2px;background:var(--brick);margin:9px 0 13px}
body.deck .slide-body{flex:1 1 auto;min-height:0}
body.deck .slide .slide-copy{font-variant-numeric:tabular-nums;max-width:min(1100px,68ch)}
body.deck .slide-controls{flex:0 0 auto;border-top:1px solid var(--rule);background:var(--paper)}
body.deck .slide-controls button{background:var(--ink);border-color:var(--ink);border-radius:2px}
body.deck .slide-controls button:disabled{opacity:.28}
body.deck .sources{color:var(--muted);flex:0 0 auto}

/* Pen-and-ink: the drawings sit on the paper. No frame, no fill, no shadow. */
body.deck .slide figure.ink{margin:0}
body.deck .slide figure.ink img{background:transparent;border:0;border-radius:0}
body.deck .slide figure.ink figcaption{color:var(--muted)}

/* The .flow rail: hairline steps on a drawn line rather than filled chips.
   .out is the conclusion (solid ink); .watch is the judgement slot and is the
   only place the brick red is allowed to carry meaning. */
body.deck .flow{background:transparent;border:0;border-top:1px solid var(--rule);border-bottom:1px solid var(--rule);border-radius:0;padding:13px 0;margin:2px 0 16px;gap:9px 8px}
body.deck .flow-step{background:transparent;border:1px solid rgba(25,23,18,.55);border-radius:2px;color:var(--ink);font-weight:500}
body.deck .flow-step.out{background:var(--ink);border-color:var(--ink);color:var(--paper);font-weight:600}
body.deck .flow-step.watch{border-color:var(--brick);border-style:dashed;color:var(--brick);background:transparent}
body.deck .flow-op{color:var(--brick);font-weight:600}
body.deck .flow-cap{color:var(--muted)}

/* Arithmetic lines. The tick hangs in the margin, so the ladder reads as a
   worked example without costing a single pixel of slide height. */
body.deck .slide-copy p.calc{position:relative;padding-left:1.15em;font-variant-numeric:tabular-nums;letter-spacing:.012em}
body.deck .slide-copy p.calc::before{content:"";position:absolute;left:0;top:.74em;width:.62em;height:1.5px;background:var(--brick)}
body.deck .has-calc .slide-copy p.calc{font-size:1.06em;line-height:1.5}
/* The address the room photographs: monospace so 0/O and 1/l are distinct from
   the back row, and a brick rule so it is found without being hunted for. */
body.deck .slide-copy p.link-line{border-left:3px solid var(--brick);padding-left:.72em;margin:.2em 0 .7em;font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace;font-size:.86em;line-height:1.45;word-break:break-all}

/* ---- lay-agenda ---- the run sheet, as a time rail. */
body.deck .lay-agenda .slide-body{display:flex;flex-direction:column;justify-content:center}
body.deck .lay-agenda .slide-copy{max-width:none;font-size:clamp(21px,2.05vw,31px)}
body.deck .lay-agenda p.agenda-row{display:grid;grid-template-columns:minmax(0,auto) 0 minmax(0,1fr);align-items:baseline;gap:0 clamp(16px,2vw,34px);border-bottom:1px solid var(--rule-soft);padding:0 0 10px;margin:0 0 10px}
body.deck .lay-agenda .agenda-time{font-variant-numeric:tabular-nums;letter-spacing:.02em;color:var(--brick);white-space:nowrap}
body.deck .lay-agenda .agenda-sep{overflow:hidden;width:0;color:transparent}
body.deck .lay-agenda .agenda-label{min-width:0}
body.deck .lay-agenda p.agenda-row:last-child{border-bottom:0}

/* ---- lay-statement ---- one thought, centred, and the rest of the slide is paper. */
body.deck .lay-statement .slide-body{display:flex;flex-direction:column;justify-content:center}
body.deck .lay-statement .slide-copy{font-size:clamp(24px,2.7vw,40px);line-height:1.5;max-width:26ch}
body.deck .lay-statement .slide-copy p{margin:0 0 .5em}

/* ---- lay-ledger ---- three or more percentages under comparison. Two text
   columns with a drawn rule: this is what buys the vertical space these slides
   do not have at 1280x720, instead of shrinking the type into the gap. */
body.deck .lay-ledger .slide-copy{max-width:none}
/* align-self:start, or the stretched copy box draws the column rule down
   through 450px of empty paper below the last line. */
body.deck .lay-ledger .slide-copy{align-self:start}
@media(min-width:1400px){
 body.deck .lay-ledger .slide-copy{columns:2;column-gap:clamp(40px,3.4vw,72px);column-rule:1px solid var(--rule-soft)}
 /* break-inside:avoid cost 148px at 1280 when the columns started at 1180 --
    two long paragraphs stacked in the first column instead of balancing. From
    1400px up there is enough measure for it to balance, and it stops a figure
    being split from its unit across the gutter ("其中9" | "個方向"). The fit
    gate at five viewports is what decides whether this holds. */
 body.deck .lay-ledger .slide-copy p{break-inside:avoid;orphans:3;widows:3;margin:0 0 15px}
}

/* ---- lay-chain ---- the causal chain is the argument. Rail full width, the
   statements under it in two columns once the frame is wide enough to hold
   them without cutting the line length below a readable measure. */
body.deck .lay-chain .slide-copy{max-width:none}
body.deck .lay-chain .slide-copy>.flow{max-width:none}
body.deck .lay-chain .slide-copy>p{max-width:min(1150px,58ch);margin:0 0 13px}

/* ---- lay-matrix ---- a slide whose argument is a table plus the reasoning
   beside it. The rail across the top is the funnel the master states (全市場 ->
   分類組 -> 人工方向 -> 同窗口模型); the table is the comparison.
   Type here is *role*-sized, not shrunk-to-fit: the rail captions and the table
   are data, and data has always sat below body copy in this deck (the caption
   under every illustration is clamp(14px,1.15vw,17px)). The reading column
   keeps the full copy size. */
body.deck .lay-matrix .slide-copy{max-width:none;align-self:start}
body.deck .selection-map{display:flex;flex-direction:column;gap:clamp(14px,1.6vw,26px)}
body.deck .coverage-rail{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:0;border-top:1px solid var(--rule);border-bottom:1px solid var(--rule);padding:10px 0}
body.deck .coverage-rail p{margin:0;padding:0 clamp(10px,1.2vw,20px);border-left:1px solid var(--rule-soft);display:flex;flex-direction:column;gap:2px}
body.deck .coverage-rail p:first-child{border-left:0;padding-left:0}
body.deck .coverage-rail b{font-size:.82em;font-weight:650;font-variant-numeric:tabular-nums;letter-spacing:.01em}
body.deck .coverage-rail span{font-size:.62em;line-height:1.45;color:var(--muted)}
body.deck .selection-columns{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,0.95fr);gap:clamp(22px,2.6vw,48px);align-items:start}
body.deck .selection-columns h3{font-size:.86em;font-weight:650;margin:0 0 .5em;color:var(--brick)}
body.deck .selection-columns p{font-size:.86em;line-height:1.62;margin:0 0 .6em}
body.deck .slide-copy table{width:100%;border-collapse:collapse;font-size:.74em;line-height:1.5;font-variant-numeric:tabular-nums}
body.deck .slide-copy th{background:transparent;font-weight:600;font-size:.86em;letter-spacing:.08em;color:var(--muted);border-bottom:1px solid var(--rule)}
body.deck .slide-copy td{border-bottom:1px solid var(--rule-soft)}
body.deck .slide-copy th,body.deck .slide-copy td{padding:7px 10px 7px 0;text-align:left;vertical-align:baseline}
body.deck .slide-copy tr>*:nth-child(2){text-align:right;padding-right:clamp(10px,1.2vw,22px)}
body.deck .slide-copy table b{font-weight:650}
body.deck .selection-footnote{font-size:.62em;line-height:1.6;color:var(--muted);border-top:1px solid var(--rule-soft);padding-top:9px;margin:0}

/* ---- lay-calc ---- a worked valuation. Narrow measure, larger figures. */
body.deck .lay-calc .slide-copy{max-width:34ch;font-size:clamp(22px,2.2vw,33px)}
body.deck .lay-calc .slide-copy p{margin:0 0 .46em}

/* ---- lay-spec / lay-brief ---- illustration plus argument.
   The drawing is a flex child with min-height:0, so it takes the height the
   copy does not use and gives it back when the copy is long. It keeps a floor
   so a tall slide fails the fit gate loudly instead of quietly rendering a
   two-pixel illustration that satisfies every geometry check for free. */
body.deck .lay-spec .slide-body.has-figure,
body.deck .lay-brief .slide-body.has-figure{align-items:stretch;gap:clamp(20px,2.4vw,42px)}
body.deck .lay-spec .slide-body.has-figure{grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);grid-template-rows:minmax(0,1fr)}
body.deck .lay-brief .slide-body.has-figure{grid-template-columns:minmax(0,1.3fr) minmax(0,0.7fr);grid-template-rows:minmax(0,1fr)}
body.deck .lay-spec .slide-body.has-figure>*,
body.deck .lay-brief .slide-body.has-figure>*{min-height:0}
body.deck .lay-spec .slide-body.has-figure figure.ink,
body.deck .lay-brief .slide-body.has-figure figure.ink{display:flex;flex-direction:column;min-height:0;height:100%}
/* min-height:100vh lets main *grow* past the frame, so the flex line never has
   negative free space and the row never shrinks: measured, the drawing kept its
   intrinsic 394px at 1280x720 and pushed the slide 66px off the bottom. The
   chrome around the drawing (masthead, heading, caption, controls) is a fixed
   pixel cost, not a fraction of the frame, so the cap is the frame minus that
   cost -- 312px at 720p, 672px at 1080p, versus a flat 363px before.
   flex:0 (not 1): with object-fit:contain a stretched box and the drawing
   inside it are two different rectangles, and the stretched version left the
   caption floating 152px below the picture it captions. Width-derived height
   plus the cap keeps box == drawing, so the caption stays attached. */
body.deck .lay-spec .slide-body.has-figure figure.ink img,
body.deck .lay-brief .slide-body.has-figure figure.ink img{flex:0 1 auto;min-height:min(240px,26vh);height:auto;width:100%;max-width:100%;object-fit:contain;object-position:center;max-height:calc(100vh - 25.5rem);max-height:calc(100dvh - 25.5rem)}
body.deck .lay-spec .slide-body.has-figure figure.ink figcaption,
body.deck .lay-brief .slide-body.has-figure figure.ink figcaption{flex:0 0 auto;max-width:none;border-top:1px solid var(--rule-soft);padding-top:9px;margin-top:10px}
/* The first line of a product slide is what the thing *is*; everything after it
   is evidence. Hierarchy without touching a word of the copy. */
body.deck .lay-spec .slide-copy,
body.deck .lay-brief .slide-copy{align-self:center}
body.deck .lay-spec .slide-copy>p:first-child{font-size:1.08em;line-height:1.5;margin-bottom:.55em}
body.deck .lay-brief .flow{padding:10px 0;margin:0 0 12px;gap:7px 6px}
body.deck .lay-brief .flow-step{font-size:clamp(14px,1.05vw,17px);padding:4px 8px}

/* ---- lay-note ---- default reading column, wider measure than the page. */
body.deck .lay-note .slide-copy{max-width:min(1180px,62ch)}

/* Narrow frames keep the single-column reading order; two columns of 20px type
   in a 600px window is not a layout, it is a puzzle. */
@media(min-width:601px) and (max-height:820px){
 body.deck .slide h2{margin:2px 0 0}
 body.deck .slide h2::after{width:36px;margin:6px 0 8px}
 body.deck .slide figure.ink figcaption{margin-top:7px;padding-top:7px}
 /* On a short frame the copy is what runs past the bottom, not the drawing --
    the drawing is already capped. Answer it with column width, not with a
    smaller type size: measured, 550px -> 650px of measure takes the 奇鋐 slide
    from ten wrapped lines to eight. The drawing stays 312px tall either way,
    because at 0.78fr it is still wider than 312 x 1100/733. */
 body.deck .lay-spec .slide-body.has-figure{grid-template-columns:minmax(0,1.22fr) minmax(0,0.78fr);gap:clamp(16px,1.8vw,30px)}
 /* lay-brief keeps its wide ratio on short frames: narrowing it here shrank the
    drawing to 337x225, below the 443x295 the shipped deck renders at 720p, and
    these two slides fit without the extra width. */
 body.deck .lay-brief .slide-body.has-figure{grid-template-columns:minmax(0,1.24fr) minmax(0,0.76fr);gap:clamp(16px,1.8vw,30px)}
}
@media(max-width:600px){
 body.deck main{min-height:0;display:block;max-width:none;padding:16px 18px 10px}
 body.deck header{display:block}
 body.deck .slide{display:block}
 body.deck .lay-statement .slide-copy{font-size:21px}
 body.deck .lay-calc .slide-copy{font-size:20px;max-width:none}
 body.deck .lay-agenda .slide-copy{font-size:19px}
 /* The base stylesheet already collapses .slide-body.has-figure to one column
    here, but the layout rules above are more specific and were still winning:
    at 375px the copy was a 140px-wide sliver beside a clipped caption. A more
    specific rule has to be undone by an equally specific one. */
 body.deck .lay-spec .slide-body.has-figure,
 body.deck .lay-brief .slide-body.has-figure{grid-template-columns:minmax(0,1fr);grid-template-rows:auto;gap:14px}
 body.deck .lay-spec .slide-copy,
 body.deck .lay-brief .slide-copy,
 body.deck .lay-ledger .slide-copy{align-self:start;columns:auto;max-width:none}
 body.deck .lay-chain .slide-copy>p,
 body.deck .lay-note .slide-copy,
 body.deck .slide .slide-copy{max-width:none}
 body.deck .selection-columns,
 body.deck .coverage-rail{grid-template-columns:minmax(0,1fr)}
 body.deck .coverage-rail p{border-left:0;padding:0}
 body.deck .coverage-rail p+p{border-top:1px solid var(--rule-soft);padding-top:7px;margin-top:7px}
 body.deck .lay-spec .slide-body.has-figure figure.ink,
 body.deck .lay-brief .slide-body.has-figure figure.ink{height:auto}
 body.deck .lay-spec .slide-body.has-figure figure.ink img,
 body.deck .lay-brief .slide-body.has-figure figure.ink img{min-height:0;max-height:38vh}
}
@media print{body.deck main{min-height:0;display:block}body.deck .slide{display:block}}
`;

// A selector that does not start at body.deck would leak the projector skin
// into after-class.html and the private prep page, which share one CSS string.
// "I remembered to prefix them" is not a check; this is.
export function assertDeckScoped(css=DECK_CSS){
 const leaks=[];
 const body=String(css).replace(/\/\*[\s\S]*?\*\//g,'');
 // Walk block by block so an @media wrapper is unwrapped rather than skipped.
 for(const block of body.split('}')){
  const head=block.split('{')[0];
  if(!head||!head.trim()||/^\s*@/.test(head.trim()))continue;
  for(const selector of head.split(','))
   if(selector.trim()&&!/^body\.deck\b/.test(selector.trim()))leaks.push(selector.trim());
 }
 if(leaks.length)throw Error('DECK_CSS selector is not scoped to body.deck: '+leaks.join(' | '));
 return true;
}
