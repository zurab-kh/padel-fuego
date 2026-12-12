// The installer uses the short "added" list. The reader keeps the entire
// release, including entries written before version numbers were introduced.
export function shouldWelcome(latest, seen, {menu, playing, invite}) {
  return !!latest?.welcome && latest.id !== seen && menu && !playing && !invite;
}

function el(tag, cls, text) {
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  if(text!=null)node.textContent=String(text);
  return node;
}

const version=e=>[e.v && 'Версия '+e.v,e.date].filter(Boolean).join(' · ');
const groups=[['added','Новое','g-add'],['improved','Улучшено','g-imp'],['fixed','Исправлено','g-fix']];

function bullets(items,cls) {
  const list=el('ul',cls);
  for(const item of items)list.append(el('li','',item));
  return list;
}

function contents(e) {
  const body=el('div','release-copy');
  if(e.intro)body.append(el('p','release-intro',e.intro));
  if(e.sections?.length) {
    for(const [i,section] of e.sections.entries()) {
      const block=el('section','release-section');
      const heading=el('h3');
      const num=el('span','chapter-number',String(i+1).padStart(2,'0'));
      num.setAttribute('aria-hidden','true');
      heading.append(num,section.title);
      block.append(heading,bullets(section.items));
      body.append(block);
    }
  } else {
    for(const [key,label,cls] of groups)if(e[key]?.length)body.append(el('h3','',label),bullets(e[key],cls));
  }
  return body;
}

function archiveEntry(e) {
  const row=el('details','release-old');
  const name=el('summary');
  name.append(el('small','',version(e)),el('strong','',e.title));
  row.append(name);
  row.addEventListener('toggle',()=>{
    if(row.open && row.childElementCount===1)row.append(contents(e));
  });
  return row;
}

export function renderNews(root,[latest,...archive]) {
  const body=root.querySelector('#newsList');
  const lead=el('article','release-lead');
  const title=el('h2','',latest.title);
  if(latest.wordmark?.length) {
    title.replaceChildren(...latest.wordmark.map(line=>el('span','',line)));
    title.setAttribute('aria-label',latest.title);
  }
  lead.append(el('small','',version(latest)),title);
  if(latest.subtitle)lead.append(el('strong','',latest.subtitle));
  const current=el('div','release-current');
  current.append(lead,contents(latest));
  const history=el('div','release-history');
  const tabs=root.querySelector('.release-tabs');
  const overview=tabs.querySelector('#newsLatest'),past=tabs.querySelector('#newsArchive');
  past.textContent='История обновлений · '+archive.length;
  past.hidden=!archive.length;
  function select(old) {
    if(old && !history.childElementCount)history.append(...archive.map(archiveEntry));
    overview.setAttribute('aria-pressed',String(!old));
    past.setAttribute('aria-pressed',String(old));
    current.hidden=old;history.hidden=!old;
    body.scrollTop=0;
  }
  overview.onclick=()=>select(false);
  past.onclick=()=>select(true);
  body.replaceChildren(current,history);
  select(false);
}
