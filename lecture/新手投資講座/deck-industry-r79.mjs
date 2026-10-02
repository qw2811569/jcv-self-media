// Projection layout: keep component labels readable; image bytes remain intact.
export const INDUSTRY_R79_CSS = `
@media(min-width:900px){
 body.deck .slide-body.figure-deck-wide-layout,
 body.deck .slide-body.figure-cooling-layout {grid-template-columns:minmax(0,.65fr) minmax(0,1.35fr)!important;gap:24px}
 body.deck .slide-body.has-figure figure.figure-deck-wide img {max-height:calc(100dvh - 230px)!important;max-width:none!important;width:100%!important;height:auto!important}
 body.deck .slide-body.figure-memory-layout {display:flex!important;flex-direction:column;gap:8px}
 body.deck .slide-body.figure-memory-layout .slide-copy {width:100%}
 body.deck .slide-body.figure-memory-layout .story-chain {display:flex!important;flex-direction:row!important;gap:12px;align-items:stretch}
 body.deck .slide-body.figure-memory-layout .sc-node {flex:1;display:flex!important;flex-direction:column;align-items:flex-start;padding:6px 12px}
 body.deck .slide-body.figure-memory-layout .sc-op {display:none}
 body.deck .slide-body.figure-memory-layout .sc-key {font-size:14px}
 body.deck .slide-body.figure-memory-layout .sc-val {font-size:19px}
 body.deck .slide-body.figure-memory-layout .sc-foot {margin:5px 0;font-size:16px}
 body.deck .slide-body.figure-memory-layout figure {width:100%;margin:0}
 body.deck .slide-body.figure-memory-layout figure.figure-memory img {width:min(100%,1040px)!important;height:calc(100dvh - 365px)!important;max-height:400px!important;object-fit:cover!important;object-position:50% 50%;margin:auto}
 body.deck .slide-body.figure-memory-layout figure figcaption {font-size:14px;line-height:1.4;margin-top:5px;padding-top:5px}
}
`;
