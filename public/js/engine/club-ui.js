import {cleanBuild,buildOptions,botCallMs} from './teamplay.js';
import {normalizeRules} from './conditions.js';
import {cities} from './tour.js';

const el=id=>document.getElementById(id);
const surfaces={club:'Клуб',neon:'Неон',beach:'Пляж',roof:'Крыша',forest:'Лес'};
const mods={normal:'Классика',double:'Два отскока',turbo:'Турбо',wind:'Ветер',low:'Низкая сетка'};
const calls={mine:'Мой!',yours:'Твой!',lob:'Свеча!',net:'К сетке!',glass:'Стекло!'};
const plans={net:'БОТ · СЕТКА',glass:'БОТ · ЗАЩИТА',lob:'БОТ · СВЕЧА'};
const keyList=Object.keys(calls);
export const describe=r=>surfaces[r?.surface||'club']+' · '+mods[r?.mod||'normal'];

export {voteResult} from './vote.js';

export function clubhouse({store,save,send,read,begin,startWarmup,frames}){
  let build=cleanBuild(store.get('build',{})),rules=normalizeRules(store.get('rules',null));
  let vote=null,voice=!!store.get('pairVoice',false),last=-Infinity,timer,hide;
  const panel=document.createElement('dialog');
  panel.id='pairSheet';document.body.append(panel);
  const add=(parent,id,cls,label,run)=>{
    const b=document.createElement('button');b.type='button';b.id=id;b.className=cls;b.textContent=label;b.onclick=run;
    parent.append(b);return b;
  };
  const labels={role:'Специализация',form:'Расстановка при подаче',shape:'Форма ракетки',foam:'Сердечник',shoes:'Обувь',wrap:'Обмотка',uniform:'Форма игрока',cheer:'Празднование'};
  const titles={role:['Универсал','Атака','Защита','Вращение'],form:['Классика','Австралия'],shape:['Капля','Круг','Алмаз'],
    foam:['Средний','Мягкий','Жёсткий'],shoes:['Баланс','Сцепление','Лёгкие'],wrap:['Штатная','Лёд','Коралл','Золото'],uniform:['Клубная','Лёд','Коралл'],cheer:['Vamos!','Браво!','Огонь!']};
  const notes={role:['Ровные характеристики','Мощнее удар, ниже контроль','Шире центр, меньше мощность. На полном заряде коснись огня или нажми Shift для рывка к мячу.','Больше вращение, уже центр. Полная шкала даёт боковой срыв.'],
    form:['Напарник-человек меняет сторону вместе с подающим. Бот остаётся на своей стороне у сетки.','Сеточник остаётся в своей полосе. Подающий закрывает свободную сторону.'],
    shoes:['Обычный разгон и скорость','Торможение и разгон +8%, скорость −2,5%','Скорость +2,5%, разгон и торможение −8%'],
    shape:['Равный баланс','Проще попасть центром, меньше сила','Больше мощность, уже центр'],
    foam:['Нейтральное касание','Больше зона точного удара, меньше скорость','Больше скорость, меньше прощения'],
    surface:['Привычный отскок и сцепление','Быстрый отскок, цепкий корт','Мягкий отскок, длиннее торможение','Ускоренное покрытие, меньше сцепление','Цепкое покрытие и низкий отскок'],
    mod:['Один отскок','Мяч можно отбить до третьего отскока','Атакующие удары быстрее на 15% по расчётному темпу','Поперечный ветер в розыгрыше','Высота сетки −20%']};
  function open(lobby){
    const {city,rackets}=read();
    const draft={...build,...(lobby?vote||normalizeRules(null):rules),city:lobby?vote?.city??city:city,voice,racket:rackets.find(r=>r.active)?.id};
    panel.innerHTML='<header><b>'+(lobby?'Подготовка пары':'План на матч')+'</b><button aria-label="Закрыть" type="button">×</button></header><main></main><footer><button class="btn btn-primary"><span>'+(lobby?'Сохранить и голосовать':'Применить')+'</span></button></footer>';
    panel.querySelector('header button').onclick=()=>panel.close();
    const root=panel.querySelector('main');
    const heading=(name,sub)=>{
      const h=document.createElement('h3');h.textContent=name;root.append(h);
      const n=document.createElement('p');n.textContent=sub;root.append(n);
    };
    function row(name,title,values,words){
      const f=document.createElement('fieldset'),l=document.createElement('legend'),hint=document.createElement('p');
      l.textContent=title;f.append(l);root.append(f);
      const buttons=values.map((v,i)=>add(f,'plan-'+name+'-'+v,'',words[i],()=>{draft[name]=v;paint()}));
      if(notes[name])f.append(hint);
      function paint(){
        buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(draft[name]===values[i])));
        hint.textContent=notes[name]?.[values.indexOf(draft[name])]||'';
      }
      paint();
    }
    heading(lobby?'Выбор корта':'Условия',lobby?'После четырёх голосов через 6 секунд начнётся разминка. Голос можно менять. При равенстве решает первый голос по порядку мест.':'Действует в быстрых матчах. В лиге и турнирах у всех одинаковая физика и базовая экипировка.');
    if(lobby)row('city','Город',[0,1,2,3],cities.map(c=>c.name));
    row('surface','Арена',Object.keys(surfaces),Object.values(surfaces));
    row('mod','Правила',Object.keys(mods),Object.values(mods));
    heading('Тактика','Твои настройки сохранятся на устройстве. В лиге игровые бонусы отключены.');
    for(const k of ['role','form'])row(k,labels[k],buildOptions[k],titles[k]);
    row('voice','Реплики напарника',[false,true],['Только текст','Озвучивать']);
    heading('Экипировка','Выбирай из открытых ракеток. Новые модели открываются за уровень.');
    row('racket','Ракетка',rackets.map(r=>r.id),rackets.map(r=>r.name));
    for(const k of ['shape','foam','shoes','wrap','uniform','cheer'])row(k,labels[k],buildOptions[k],titles[k]);
    panel.querySelector('footer button').onclick=()=>{
      build=cleanBuild(draft);voice=draft.voice;store.set('pairVoice',voice);store.set('build',build);
      if(lobby)vote={...normalizeRules(draft),city:draft.city};
      else {rules=normalizeRules(draft);store.set('rules',rules)}
      panel.close();save(draft.racket);
    };
    panel.showModal();root.scrollTop=0;
  }
  const quick=add(el('quickBack').parentElement,'planQuick','planBtn','Тактика',()=>open(false));
  const controls=document.createElement('div');controls.id='prepRow';
  el('lobbyLen').before(controls);
  add(controls,'planLobby','planBtn','Тактика и голос',()=>open(true));
  const warm=add(controls,'warmStart','planBtn','Разминка',startWarmup);
  const hud=el('hud');
  const beginBtn=add(hud,'warmBegin','planBtn hidden','Начать матч',begin);
  const dock=document.createElement('div');dock.id='pairDock';dock.className='hidden';hud.append(dock);
  const choices=document.createElement('div');choices.id='callChoices';choices.hidden=true;dock.append(choices);
  const notice=document.createElement('div');notice.id='pairNotice';notice.setAttribute('role','status');notice.hidden=true;hud.append(notice);
  const notify=(label,spoken)=>{
    notice.textContent=label;notice.hidden=false;
    clearTimeout(hide);hide=setTimeout(()=>notice.hidden=true,1350);
    if(voice && spoken && read(false).sound && window.speechSynthesis){
      const local=speechSynthesis.getVoices().find(v=>v.lang.startsWith('ru')&&v.localService);
      if(local&&!speechSynthesis.speaking){
        const u=new SpeechSynthesisUtterance(spoken);u.voice=local;u.rate=1.2;u.lang='ru-RU';speechSynthesis.speak(u);
      }
    }
  };
  let callInterval=1200;
  function signal(code){
    choices.hidden=true;
    if(!calls[code]||performance.now()-last<callInterval)return;
    const message=send(code);
    if(!message)return;
    if(message===true)last=performance.now();
    notify(message===true?'Ты · '+calls[code]:message);
  }
  for(const code of keyList)add(choices,'call-'+code,'',calls[code],()=>signal(code));
  const button=add(dock,'callMain','',calls.mine,null);
  button.title='Касание — быстрый сигнал. Удерживай для выбора. Клавиши 1–5.';
  let openAt=0,held=false,pid=null;
  function cancel(){clearTimeout(timer);choices.hidden=true;held=false;pid=null;}
  button.onpointerdown=e=>{
    e.preventDefault();pid=e.pointerId;button.setPointerCapture(pid);
    if(!choices.hidden){cancel();return}
    timer=setTimeout(()=>{choices.hidden=false;held=true;openAt=performance.now()},180);
  };
  button.onpointerup=e=>{
    if(pid!==e.pointerId)return;pid=null;clearTimeout(timer);
    if(!held){signal(button.dataset.code);return}
    held=false;
    const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('#callChoices button');
    if(target)target.click();
  };
  button.onpointercancel=cancel;
  button.onclick=e=>{if(!e.detail&&e.pointerType!=='touch'&&e.pointerType!=='mouse')signal(button.dataset.code)};
  window.addEventListener('keydown',e=>{
    if(e.repeat||dock.classList.contains('hidden')||panel.open||!read(false).playing)return;
    if(/^Digit[1-5]$/.test(e.code))signal(keyList[Number(e.code[5])-1]);
  });
  const sync=document.createElement('i');sync.id='pairSync';dock.append(sync);
  return {
    get build(){return build},get rules(){return rules},get vote(){return vote},
    clearVote(){vote=null;},
    lobby(isHost,isTour){controls.classList.toggle('hidden',isTour);warm.hidden=!isHost},
    close(){cancel();panel.close();notice.hidden=true;last=-Infinity},
    receive(code,name){if(Object.hasOwn(calls,code))notify(name+' · '+calls[code],calls[code])},
    celebrate(label){notify(label)},
    tick(g,slot,partnerBot,side,chem,captain,tr){
      const active=slot>=0 && g.mode==='2v2' && !g.practice && ['rally','serve'].includes(g.phase);
      dock.classList.toggle('hidden',!active);
      beginBtn.classList.toggle('hidden',!(g.warmup && captain));
      if(!active){cancel();return}
      dock.classList.toggle('lefty',side);
      callInterval=partnerBot?botCallMs:1200;
      const incoming=g.phase==='rally' && g.shot?.team!==Math.floor(slot/2);
      const cue=partnerBot && tr?.cues?.[slot^1];
      const plan=cue && plans[cue.lob?'lob':cue.stance?.code];
      if(plan){
        if(button.dataset.plan!==plan)button.dataset.plan=plan;
      }else if(button.dataset.plan)delete button.dataset.plan;
      let code=incoming?'mine':g.warmup?'lob':'net';
      if(partnerBot){
        if(incoming && g.shot?.sv){
          const botReceives=(g.score.p[0]+g.score.p[1])%2===((slot^1)%2);
          code=botReceives?'lob':'glass';
        }else if(incoming)code=tr?.call?.code==='mine'?'yours':'mine';
        else if(cue?.stance?.code==='net')code='glass';
      }
      if(button.dataset.code!==code){button.dataset.code=code;button.textContent=calls[code]}
      const pct=Math.floor(chem.meter*100);
      if(sync.dataset.m!==String(pct)){sync.dataset.m=pct;sync.style.width=pct+'%'}
      if(!choices.hidden && performance.now()-openAt>3000)cancel();
    }
  };
}
