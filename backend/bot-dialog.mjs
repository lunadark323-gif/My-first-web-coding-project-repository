import {randomBytes} from 'node:crypto';
import {catalog,rentalQuote} from './pricing.mjs';
import {TERMS_VERSION,termsRecord} from './domain.mjs';
const classes={'Все классы':'all','Эконом':'economy','Средний класс':'comfort','Бизнес':'business'};
const uses={'Любая задача':'all','Город и КМВ':'city','Семья и компания':'family','Деловая поездка':'business','Кроссовер':'crossover'};
const places=['Минеральные Воды','Аэропорт Минеральные Воды','Пятигорск','Ессентуки','Кисловодск','Железноводск'];
const menu=['🚙 Выбрать автомобиль','📋 Мои заявки','📜 Условия проката','🏔 Куда поехать','💡 Лайфхаки','🤝 Наш партнёр'];
const money=n=>new Intl.NumberFormat('ru-RU').format(n);
export function parseDate(text){const m=text.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);if(!m)return null;const iso=`${m[3]}-${m[2]}-${m[1]}`;const d=new Date(iso+'T12:00:00+03:00');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===iso?iso:null;}
export function createBotDialog({db,send,photo,adminChat="",now=Date.now}){
  db.exec('CREATE TABLE IF NOT EXISTS bot_sessions(chat TEXT PRIMARY KEY,payload TEXT NOT NULL,updated INTEGER NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS booking_contacts(booking_id TEXT PRIMARY KEY,contact TEXT NOT NULL)');
  const save=(chat,s)=>db.prepare('INSERT INTO bot_sessions(chat,payload,updated) VALUES(?,?,?) ON CONFLICT(chat) DO UPDATE SET payload=excluded.payload,updated=excluded.updated').run(chat,JSON.stringify(s),now());
  const say=(chat,text,buttons=menu)=>send('sendMessage',{chat_id:chat,text,reply_markup:{keyboard:buttons.map(x=>Array.isArray(x)?x:[x]),resize_keyboard:true}});
  const day=offset=>new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(now()+offset*86400000));
  const timestamp=(date,time)=>Date.parse(date+'T'+time+':00+03:00');
  async function ask(chat,s){save(chat,s);const back=['↩ Главное меню'];
    if(s.step==='class')return say(chat,'Какой класс автомобиля выбираем?', [...Object.keys(classes),...back]);
    if(s.step==='use')return say(chat,'Для какой поездки нужен автомобиль?', [...Object.keys(uses),...back]);
    if(s.step==='car'){const cars=catalog.cars.filter(c=>(s.category==='all'||c.category===s.category)&&(s.use==='all'||c.uses.includes(s.use)));if(!cars.length){s.use='all';return ask(chat,s);}s.options=cars.map(c=>c.id);save(chat,s);return say(chat,'Выберите модель. Тариф за сутки зависит от срока аренды; наличие подтверждает менеджер.\n\n'+cars.map(c=>`${c.name}\n${c.year} г. · АКПП · ${c.seats} мест\n1 сутки: ${money(c.rates[0])} ₽; 3–6 суток: ${money(c.rates[2])} ₽/сут. Залог: ${money(c.deposit)} ₽.`).join('\n\n'),[...cars.map(c=>c.name),'↩ Изменить класс',...back]);}
    if(s.step==='startDate'||s.step==='endDate')return say(chat,(s.step==='startDate'?'Дата получения':'Дата возврата')+' (московское время). Выберите кнопку или напишите ДД.ММ.ГГГГ, например '+day(1)+'.',[day(0),day(1),day(3),day(7),...back]);
    if(s.step==='startTime'||s.step==='endTime')return say(chat,(s.step==='startTime'?'Время получения':'Время возврата')+' · МСК. Можно выбрать любое время с точностью до минуты. Нажмите кнопку своего времени или напишите, например, 09:35.',[s.step==='startTime'?'🕒 Своя подача':'🕒 Своё время возврата',['08:00','09:00','10:00'],['12:00','15:00','18:00'],['20:00','22:00','00:00'],...back]);
    if(s.step==='pickup')return say(chat,'Где получить автомобиль?', [...places,...back]);
    if(s.step==='route')return say(chat,'Особый маршрут? Доплата зависит от модели. Поездки согласуются; бездорожье запрещено.', [...Object.values(catalog.routes).map(r=>r.name),...back]);
    if(s.step==='equipment')return say(chat,'Дополнительное оборудование (один вариант, как на сайте):\n'+Object.values(catalog.equipment).map(r=>r.name+' — '+money(r.daily)+' ₽/сут.').join('\n'),[...Object.values(catalog.equipment).map(r=>r.name),...back]);
    if(s.step==='summary'){let q;try{q=rentalQuote({car_id:s.car_id,start:s.startDate+'T'+s.startTime+':00+03:00',end:s.endDate+'T'+s.endTime+':00+03:00',pickup:s.pickup,route:s.route,equipment:s.equipment},now());}catch{ s.step='startDate';await say(chat,'Проверьте период: получение должно быть в будущем, возврат — позже получения. Максимальный срок — 90 суток.');return ask(chat,s);}s.quote=q;s.termsOfferedVersion=TERMS_VERSION;save(chat,s);return say(chat,`Ваш расчёт\n\n${q.car}\nПолучение: ${s.startDate} ${s.startTime} МСК\nВозврат: ${s.endDate} ${s.endTime} МСК\nМесто: ${q.pickup}\nСрок: ${q.days} сут.\nМаршрут: ${catalog.routes[q.route].name}, доплата ${money(q.routeFee)} ₽\nОборудование: ${catalog.equipment[q.equipment].name}, ${money(q.equipmentFee)} ₽\nАренда и опции: ${q.total===null?'договорная стоимость':money(q.total)+' ₽'}\nЗалог отдельно: ${money(q.deposit)} ₽\n\nПодача и возврат рассчитываются отдельно. Это предварительный расчёт. Окончательная цена согласовывается при подаче автомобиля, до подписания договора и оплаты. Оплата при выдаче — наличными или переводом.\nОткройте условия: https://storojbot.online/terms-2026-12-06-v2.html\nНажимая «✅ Сохранить заявку», вы подтверждаете ознакомление с этой редакцией.`,['✅ Сохранить заявку','✏ Изменить даты','↩ Изменить класс',...back]);}
  }
  return async function handle(m){const chat=String(m.chat.id),text=(m.text||'').trim();if(/^\/(id|privacy|status)(?:@\w+)?$/.test(text))return false;
    const reply=text.match(/^\/reply ([a-f0-9]{10,40}) ([\s\S]{1,3000})$/);
    if(reply&&adminChat&&chat===String(adminChat)){const found=db.prepare('SELECT id,chat FROM bookings WHERE substr(id,1,?)=?').all(reply[1].length,reply[1]);if(found.length!==1||!found[0].chat){await say(chat,'Заявка не найдена или номер неоднозначен.');return true;}await say(found[0].chat,'Сообщение менеджера по заявке № '+found[0].id.slice(0,10)+'\n\n'+reply[2]+'\n\nЧтобы ответить, нажмите «✉ Написать менеджеру».',[...menu,'✉ Написать менеджеру']);await say(chat,'Ответ отправлен клиенту.');return true;}
    const contactSession=db.prepare('SELECT payload FROM bot_sessions WHERE chat=?').get(chat);const cs=contactSession?JSON.parse(contactSession.payload):{};
    if(cs.step==='contact'&&!menu.includes(text)&&text!=='↩ Главное меню'&&!text.startsWith('/')){
      if(text==='✅ Связаться в Telegram'){db.prepare('INSERT OR REPLACE INTO booking_contacts VALUES(?,?)').run(cs.booking,'Связь в Telegram');save(chat,{booking:cs.booking});await say(chat,'Спасибо! Заявка принята. Менеджер свяжется с вами здесь, в Telegram. Бронь подтвердит отдельно.\nУчебная демонстрация: документы и оплату не отправляйте.',[...menu,'✉ Написать менеджеру']);if(adminChat)try{const q=JSON.parse(db.prepare('SELECT payload FROM bookings WHERE id=?').get(cs.booking).payload);await say(adminChat,'Новая учебная заявка № '+cs.booking.slice(0,10)+'\n'+q.car+'\n'+q.start+' → '+q.end+'\nКонтакт: Telegram\nОтвет клиенту: /reply '+cs.booking.slice(0,10)+' ваш текст');}catch{}return true;}
      await say(chat,'Для учебной заявки выберите связь в Telegram. Номер телефона и настоящие документы не требуются.',['✅ Связаться в Telegram','↩ Главное меню']);return true;
    }
    if(text==='✉ Написать менеджеру'){const last=db.prepare('SELECT id FROM bookings WHERE chat=? ORDER BY rowid DESC LIMIT 1').get(chat);if(!last){await say(chat,'Сначала создайте заявку.');return true;}save(chat,{step:'message',booking:last.id});await say(chat,'Напишите вопрос менеджеру одним сообщением. Не отправляйте паспортные данные.',['↩ Главное меню']);return true;}
    if(cs.step==='message'&&text!=='↩ Главное меню'&&!text.startsWith('/')){if(!adminChat){await say(chat,'Уведомления менеджеру пока не настроены. Владелец должен заполнить ADMIN_CHAT_ID на сервере.');return true;}try{await say(adminChat,'Вопрос по заявке № '+cs.booking.slice(0,10)+'\n'+text.slice(0,3000)+'\n\nОтвет: /reply '+cs.booking.slice(0,10)+' ваш текст');save(chat,{booking:cs.booking});await say(chat,'Сообщение передано менеджеру. Ответ придёт сюда.',[...menu,'✉ Написать менеджеру']);}catch{await say(chat,'Telegram пока не доставил сообщение. Попробуйте ещё раз.');}return true;}
    const linked=text.match(/^\/start(?:@\w+)? ([a-f0-9]{40})$/);if(linked){const r=db.prepare('SELECT * FROM bookings WHERE id=? AND expires>?').get(linked[1],now());if(!r||(r.chat&&r.chat!==chat)){await say(chat,'Ссылка недействительна. Создайте новую заявку на сайте или выберите автомобиль здесь.');return true;}db.prepare('UPDATE bookings SET chat=? WHERE id=?').run(chat,r.id);const q=JSON.parse(r.payload),fmt=x=>new Date(x).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'});save(chat,{step:'contact',booking:r.id});await say(chat,`Получил вашу заявку с сайта 🚙\n${q.car}\nПолучение: ${fmt(q.start)} МСК\nВозврат: ${fmt(q.end)} МСК\nМесто: ${q.pickup}\nСтоимость: ${q.total===null?'договорная':money(q.total)+' ₽'}\nЗалог отдельно: ${money(q.deposit)} ₽\n\nВаша заявка принята! Это учебная заявка, бронь подтверждает менеджер отдельно. Выберите связь в Telegram — ответ придёт в этот чат. Настоящие документы и оплату не отправляйте.`,['✅ Связаться в Telegram','↩ Главное меню']);return true;}

    if(text==='📋 Мои заявки'){const rows=db.prepare('SELECT id,payload,status FROM bookings WHERE chat=? ORDER BY rowid DESC LIMIT 5').all(chat);await say(chat,rows.length?rows.map(r=>{const q=JSON.parse(r.payload);return `${q.car}\n${q.start} → ${q.end}\nСтатус: ${({pending:'Ожидает менеджера',review:'На проверке',confirmed:'Подтверждена',returned:'Завершена',cancelled:'Отменена'})[r.status]||r.status}\n№ ${r.id.slice(0,10)}`;}).join('\n\n'):'Сохранённых заявок пока нет. Нажмите «🚙 Выбрать автомобиль».');return true;}
    const info={'📜 Условия проката':'Паспорт (разворот и регистрация) и водительское удостоверение (обе стороны). До 25 лет или при стаже менее 3 лет — индивидуальное решение. Лимит 300 км/сут., перепробег 5–15 ₽/км по модели. От 25 суток — договорная цена. Окончательная цена согласовывается при подаче автомобиля, до подписания договора и оплаты. Оплата при выдаче — наличными или переводом.\n\nБесплатная дневная подача 09:00–18:00 от 3 суток, Ессентуки — от 5, Кисловодск — от 7. Другие сроки и ночная подача — отдельно. Страхование и ответственность уточняются в договоре. Россия и зарубежные поездки — по согласованию.\n\nНе отправляйте паспорт в Telegram. Приём документов пока отключён. Источник: https://faetonkmv.ru/', '🏔 Куда поехать':'Пятигорск — Машук и канатная дорога.\nКисловодск — парк, Долина роз и канатка.\nЖелезноводск — озеро и лесные прогулки.\nАрхыз — хвойные долины.\nТеберда — река и заповедные места.\nДомбай — горы и канатные дороги.\nПриэльбрусье — Баксанская долина и Эльбрус.\nДорога на Джилы-Су — серпантины, согласование и доплата.\n\nМаршруты согласуйте с прокатчиком. Бездорожье запрещено; парки и заповедные тропы — для пеших прогулок.', '💡 Лайфхаки':'📷 При получении и возврате снимите кузов, колёса, стёкла, салон, пробег и топливо. Повреждения внесите в акт.\n🗺 Скачайте офлайн-карту и сохраните контакты прокатчика.\n🧳 Сообщите число пассажиров, размеры багажа и необходимость детского кресла заранее.', '🤝 Наш партнёр':'Семейная стоматология\nhttps://stomkmv.ru/'};
    if(info[text]){await say(chat,info[text]);return true;}
    if(text==='↩ Главное меню'||/^\/start(?:@\w+)?$/.test(text)||text==='/menu'){save(chat,{});await say(chat,'Я Михаил 🚙 Здесь можно выбрать машину, даты и время, место получения и опции, рассчитать аренду и сохранить заявку. Начнём?');return true;}
    let row=db.prepare('SELECT payload,updated FROM bot_sessions WHERE chat=?').get(chat),s=row&&now()-row.updated<86400000?JSON.parse(row.payload):{};
    if(text==='🚙 Выбрать автомобиль'||text==='↩ Изменить класс'){await ask(chat,{step:'class'});return true;}
    if(!s.step){await say(chat,'Выберите действие кнопкой под полем сообщения. Для подбора машины нажмите «🚙 Выбрать автомобиль».');return true;}
    if(text==='✏ Изменить даты'){s.step='startDate';await ask(chat,s);return true;}
    if(s.step==='class'&&classes[text]){s.category=classes[text];s.step='use';}
    else if(s.step==='use'&&uses[text]){s.use=uses[text];s.step='car';}
    else if(s.step==='car'){const c=catalog.cars.find(c=>c.name===text&&s.options.includes(c.id));if(!c){await ask(chat,s);return true;}s.car_id=c.id;s.step='startDate';if(photo)try{await photo(chat,c);}catch{await say(chat,'Фото пока недоступно. Продолжим подбор.');}}
    else if(s.step==='startDate'||s.step==='endDate'){
      const d=parseDate(text);
      if(!d){await say(chat,'Не удалось прочитать дату. Формат: ДД.ММ.ГГГГ.');await ask(chat,s);return true;}
      const earliest=s.step==='startDate'?parseDate(day(0)):s.startDate;
      if(d<earliest){await say(chat,s.step==='startDate'?'Эта дата уже прошла. Выберите сегодня или более позднюю дату по Москве.':'Дата возврата не может быть раньше даты получения.');await ask(chat,s);return true;}
      s[s.step]=d;s.step=s.step==='startDate'?'startTime':'endTime';
    }
    else if(s.step==='startTime'||s.step==='endTime'){
      const isStart=s.step==='startTime';
      if(text==='📅 Изменить дату'){s.step=isStart?'startDate':'endDate';await ask(chat,s);return true;}
      if(['🕒 Своя подача','🕒 Своё время возврата'].includes(text)){await say(chat,'Напишите точное время '+(isStart?'подачи':'возврата')+' по Москве, например 09:35.',['📅 Изменить дату','↩ Главное меню']);return true;}
      const t=text.match(/^(\d{1,2})[:. ]([0-5]\d)$/);
      if(!t||Number(t[1])>23){await say(chat,'Введите время от 00:00 до 23:59, например 09:35.');await ask(chat,s);return true;}
      const time=t[1].padStart(2,'0')+':'+t[2],chosen=timestamp(isStart?s.startDate:s.endDate,time);
      const start=timestamp(s.startDate,s.startTime);
      if(isStart?chosen<=now():chosen<=start||chosen-start>90*86400000){
        const reason=isStart?'Это время получения уже прошло.':chosen<=start?'Возврат должен быть позже получения.':'Срок аренды не может превышать 90 суток.';
        await say(chat,reason+' Введите другое время по Москве или измените дату.',['📅 Изменить дату','↩ Главное меню']);return true;
      }
      s[s.step]=time;s.step=isStart?'endDate':'pickup';
    }
    else if(s.step==='pickup'&&places.includes(text)){s.pickup=text;s.step='route';}
    else if(s.step==='route'){const r=Object.entries(catalog.routes).find(([,v])=>v.name===text);if(!r){await ask(chat,s);return true;}s.route=r[0];s.step='equipment';}
    else if(s.step==='equipment'){const r=Object.entries(catalog.equipment).find(([,v])=>v.name===text);if(!r){await ask(chat,s);return true;}s.equipment=r[0];s.step='summary';}
    else if(s.step==='summary'&&text==='✅ Сохранить заявку'){if(s.termsOfferedVersion!==TERMS_VERSION){await ask(chat,s);return true;}const q=rentalQuote({car_id:s.car_id,start:s.startDate+'T'+s.startTime+':00+03:00',end:s.endDate+'T'+s.endTime+':00+03:00',pickup:s.pickup,route:s.route,equipment:s.equipment},now());const id=randomBytes(20).toString('hex');db.prepare('INSERT INTO bookings(id,payload,expires,chat) VALUES(?,?,?,?)') .run(id,JSON.stringify({...q,terms_ack:termsRecord('telegram',now())}),now()+86400000,chat);save(chat,{step:'contact',booking:id});await say(chat,`Ваша заявка принята! № ${id.slice(0,10)}\n\nВыберите, как с вами связаться. В учебном режиме используем Telegram: менеджер ответит прямо здесь. Бронь подтверждается отдельно. Документы и оплату не отправляйте.`,['✅ Связаться в Telegram','↩ Главное меню']);return true;}
    await ask(chat,s);return true;
  };
}
