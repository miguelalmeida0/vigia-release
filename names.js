// Presentation only. Never use a translated label as an identifier, a signature input
// or evidence of which services a site provides. Also runs in the offline receiver.
function directoryNames() {
  const language=['EN','FR','DE','PT','ES','IT'];
  const numbers=['No.','n°','Nr.','n.º','n.º','n.'];
  const concept={
    hospital:['Hospital','Hôpital','Krankenhaus','Hospital','Hospital','Ospedale'],
    clinical:['Clinical Hospital','Hôpital clinique','Klinikum','Hospital clínico','Hospital clínico','Ospedale clinico'],
    regional:['Regional Clinical Hospital','Hôpital clinique régional','Regionalklinikum','Hospital clínico regional','Hospital clínico regional','Ospedale clinico regionale'],
    city:['City Clinical Hospital','Hôpital clinique municipal','Städtisches Klinikum','Hospital clínico municipal','Hospital clínico municipal','Ospedale clinico comunale'],
    municipal:['City Hospital','Hôpital municipal','Städtisches Krankenhaus','Hospital municipal','Hospital municipal','Ospedale comunale'],
    district:['District Hospital','Hôpital de district','Kreiskrankenhaus','Hospital distrital','Hospital de distrito','Ospedale distrettuale'],
    county:['Regional Hospital','Hôpital régional','Regionalkrankenhaus','Hospital regional','Hospital regional','Ospedale regionale'],
    children:["Children’s Hospital",'Hôpital pédiatrique','Kinderkrankenhaus','Hospital pediátrico','Hospital pediátrico','Ospedale pediatrico'],
    maternity:['Maternity Hospital','Maternité','Geburtsklinik','Maternidade','Hospital de maternidad','Ospedale di maternità'],
    urgent:['Urgent Care','Soins urgents','Notfallversorgung','Atendimento urgente','Atención urgente','Assistenza urgente'],
    emergency:['Emergency Hospital','Hôpital d’urgence','Notfallkrankenhaus','Hospital de urgência','Hospital de urgencias','Ospedale di emergenza'],
    university:['University Hospital','Hôpital universitaire','Universitätsklinikum','Hospital universitário','Hospital universitario','Ospedale universitario'],
    general:['General Hospital','Hôpital général','Allgemeines Krankenhaus','Hospital geral','Hospital general','Ospedale generale'],
    medical:['Medical Centre','Centre médical','Medizinisches Zentrum','Centro médico','Centro médico','Centro medico'],
    clinic:['Clinic','Clinique','Klinik','Clínica','Clínica','Clinica'],
    poly:['Polyclinic','Polyclinique','Poliklinik','Policlínica','Policlínica','Poliambulatorio'],
    health:['Health Centre','Centre de santé','Gesundheitszentrum','Centro de saúde','Centro de salud','Centro sanitario'],
    outpatient:['Outpatient Clinic','Consultations externes','Ambulanz','Consultas externas','Consultas externas','Ambulatorio'],
    pharmacy:['Pharmacy','Pharmacie','Apotheke','Farmácia','Farmacia','Farmacia'],
    civil:['New Civil Hospital','Nouvel Hôpital Civil','Neues Bürgerspital','Novo Hospital Civil','Nuevo Hospital Civil','Nuovo Ospedale Civile'],
    dental:['Dental Clinic','Clinique dentaire','Zahnklinik','Clínica dentária','Clínica dental','Clinica odontoiatrica'],
    nursing:['Nursing Home','Maison de soins','Pflegeheim','Lar de cuidados','Residencia asistida','Casa di cura']
  };
  const phrases={
    civil:'nouvel hôpital civil',
    city:'міська клінічна лікарня|городская клиническая больница|градска клиничка болница|гарадская клінічная бальніца',
    regional:'обласна клінічна лікарня|областная клиническая больница|абласная клінічная бальніца',
    county:'обласна лікарня|областная больница|szpital wojewódzki|spitalul județean|oblastní nemocnice|regionshospitalet|περιφερειακό νοσοκομείο',
    municipal:'міська лікарня|городская больница|градска болница|городская больница|szpital miejski|spitalul municipal|městská nemocnice|kaupunginsairaala|şehir hastanesi',
    district:'районна лікарня|районная больница|kreiskrankenhaus|szpital powiatowy',
    clinical:'клінічна лікарня|клиническая больница|клінічний госпіталь|szpital kliniczny|kliniczny szpital|klinički bolnički centar|klinički centar|spitalul clinic|კლინიკური საავადმყოფო|klinikum',
    urgent:'невідкладна медична допомога|невідкладна допомога|неотложная помощь|urgência|urgencias|urgences|legevakt|notfallversorgung',
    emergency:'лікарня швидкої медичної допомоги|больница скорой медицинской помощи|spitalul de urgență',
    maternity:'пологовий будинок|родильный дом|роддом|радзільны дом|maternité|maternidade|maternità|maternidad|maison de naissance|μαιευτήριο|geburtsklinik|porodnice',
    children:'дитяча лікарня|детская больница|szpital dziecięcy|kinderkrankenhaus|hôpital pédiatrique|ospedale pediatrico|hospital infantil|barnsjukhus|παιδιατρικό νοσοκομείο',
    university:'університетська лікарня|университетская больница|университетска болница|умбал|πανεπιστημιακό νοσοκομείο|universitätsklinikum|universitätskrankenhaus|hôpital universitaire|centre hospitalier universitaire|chu|universitetssjukhus|universitetssjukhuset|universitetssykehus|universitetshospital|universitair ziekenhuis|szpital uniwersytecki|fakultní nemocnice|univerzitná nemocnica|universitair medisch centrum|universitätsklinik|yliopistollinen sairaala|üniversitesi hastanesi|ospedale universitario',
    general:'загальна лікарня|општа болница|opšta bolnica|opća bolnica|γενικό νοσοκομείο|γεν. νοσ.|мбал|обща болница|allgemeines krankenhaus|algemeen ziekenhuis|γενικο νοσοκομειο',
    medical:'медичний центр|медицинский центр|медицински център|медцентр|мед.центр|ιατρικό κέντρο|ιατρικό|სამედიცინო ცენტრი|բժշկական կենտրոն|centrum medyczne|centre médical|medisch centrum|centro médico|centro medico|medizinisches zentrum|centrul medical|medical center|tıp merkezi',
    health:'центр здоров’я|дом здравља|dom zdravlja|zdravstveni dom|здравен център|κέντρο υγείας|sveikatos centras|centro de salud|centro de saúde|centre de salut|centre de santé|terveyskeskus|vårdcentralen|vårdcentral|heilsugæslan|helsehus|sağlık merkezi|gesundheitszentrum',
    outpatient:'амбулаторія|амбулатория|consultas externas|εξωτερικά ιατρεία|ambulatorio|przychodnia|consultation externe|poliklinikleri',
    poly:'поліклініка|полікліника|поликлиника|паліклініка|policlinica|policlínica|poliklinika|poliklinik|polyclinique|πολυκλινική',
    dental:'стоматологічна клініка|стоматология|стоматологія|cabinet dentaire|clínica dentária|clínica dental|zahnklinik|gabinet stomatologiczny|tandklinik',
    nursing:'sykehjem|sjukhem|maison de retraite|pflegeheim|verpleeghuis|casa di riposo|dom opieki',
    pharmacy:'аптека|φαρμακείο|apotheke|apotheek|farmacia|farmácia|pharmacie|apteka|eczane|apteekki|apotek|apoteket|vaistinė|apoteket|aptieka|lékarna|lékárna',
    clinic:'клініка|клиника|клінічний центр|κλινική|კლინიკა|կլինիկա|klinik|kliniken|klinikken|kliniek|klinika|klīnika|clínica|clinique|clinica|kliniği|klínika|klinikë|klínica|ordinacija',
    hospital:'лікарня|больница|бальніца|шпиталь|госпіталь|госпиталь|болница|νοσοκομείο|νοσοκομειο|საავადმყოფო|հիվանդանոց|hôpital|hopital|hôpitaux|centre hospitalier|krankenhaus|klinikum|landeskrankenhaus|spital|spitalul|spitali|sjukhuset|sjukhus|sykehus|sygehus|sairaala|sjúkrahús|ziekenhuis|ziekenhuizen|szpital|nemocnice|nemocnica|kórház|kórháza|bolnica|bolnišnica|slimnīca|ligoninė|haigla|hastanesi|hastane|xəstəxanası|ospedale|ospedali|ospedale civile|hospitais'
  };
  const words={
    'медичної допомоги':'of Medical Care','медико-генетичний':'Medical Genetics','діагностічне':'Diagnostic','наркологічне':'Addiction Treatment','патологічної анатомії':'of Pathology','оксфорд медікал':'Oxford Medical','швидкої допомоги':'Emergency','університетська':'University','перинатальний':'Perinatal','стаціонар':'Inpatient Unit','травматологічний пункт':'Trauma Unit','психіатрії':'of Psychiatry','хірургії':'Surgery','серцево-судинної':'Cardiovascular','пластичної':'Plastic','гастроентерологічний':'Gastroenterology','ендокринологічний':'Endocrinology','національний':'National','харчоблок':'Catering Unit','лікувально-діагностичний':'Treatment and Diagnostic','первинної медико-санітарної допомоги':'Primary Care','лабораторія':'Laboratory','геронтології':'of Gerontology','дитячої':'Children’s','охорони здоров’я':'Health','міністерства':'Ministry','гінекологічна':'Gynaecology','науково-практичний':'Research and Practice','дитинства':'Childhood','материнства':'Maternity','господарчій блок':'Service Building','травматології':'Traumatology','педіатрії':'Paediatrics','стаціонарне':'Inpatient','управління медичних послуг та реабілітації':'Medical Services and Rehabilitation Administration','медичних технологій':'Medical Technologies','спортивної':'Sports','інноваційних':'Innovative','надання':'Provision','хоспіс':'Hospice','терапії':'Therapy','медичних послуг':'Medical Services','реабілітації':'Rehabilitation','інтенсивного лікування':'Intensive Care','ендокринної':'Endocrine',
    'plastikkirurgi':'Plastic Surgery','centro de ambulatório':'Outpatient Centre','institut de cancerologie':'Cancer Institute','estrada':'Road','hospital universitário':'University Hospital','hospital universitario':'University Hospital',
    'київська':'Kyiv','київський':'Kyiv','киівський':'Kyiv','київ':'Kyiv','києва':'Kyiv','киев':'Kyiv','киевская':'Kyiv','львівська':'Lviv','львівський':'Lviv','одеська':'Odesa','харківська':'Kharkiv','дніпровська':'Dnipro','чернігівська':'Chernihiv','івано-франківська':'Ivano-Frankivsk','запорізька':'Zaporizhzhia','московская':'Moscow','мінська':'Minsk','минская':'Minsk','броварська':'Brovary','ірпінська':'Irpin','бучанська':'Bucha','вишгородська':'Vyshhorod','україни':'Ukraine','добробут':'Dobrobut','дитяча':'Children’s','дитячий':'Children’s','детская':'Children’s','міська':'City','міський':'City','городская':'City','обласна':'Regional','обласний':'Regional','областная':'Regional','клінічна':'Clinical','клиническая':'Clinical','клінічний':'Clinical','центральна':'Central','центральная':'Central','головний':'Main','інститут':'Institute','институт':'Institute','відділення':'Department','відділ':'Department','отделение':'Department','центр':'Centre','району':'District','імені':'named after','ім.':'named after','кардіологічний':'Cardiology','кардіології':'of Cardiology','серця':'of the Heart','онкологічний':'Oncology','онкології':'of Oncology','травматології та ортопедії':'of Traumatology and Orthopaedics','швидкої медичної допомоги':'of Emergency Medicine','нейрохірургії':'of Neurosurgery','на залізничному транспорті':'for Railway Workers','психіатрична':'Psychiatric','психиатрическая':'Psychiatric','психоневрологічна':'Neuropsychiatric','туберкульозна':'Tuberculosis','інфекційна':'Infectious Diseases','багатопрофільна':'Multidisciplinary','неврологічний':'Neurology','військовий':'Military','шпиталь':'Hospital','санаторій':'Sanatorium','диспансер':'Dispensary','протитуберкульозний':'Tuberculosis','діагностичний':'Diagnostic','реабілітаційний':'Rehabilitation','ветеранів війни':'for War Veterans','αθηνών':'Athens','αθήνας':'Athens','αθήνα':'Athens','θεσσαλονίκης':'Thessaloniki','παίδων':'Children’s','περιφερειακό':'Regional','γενικό':'General','университетска':'University','szpital specjalistyczny':'Specialist Hospital','państwowy':'State','specjalistyczny':'Specialist','samodzielny publiczny':'Independent Public','centralny':'Central','zentrum':'Centre','eğitim ve araştırma':'Training and Research','özel':'Private','üniversitesi':'University','tıp fakültesi':'Faculty of Medicine','keskussairaala':'Central Hospital','consultas externas':'Outpatient Clinic','hospital de dia':'Day Hospital','de urgência':'Emergency','pronto soccorso':'Emergency Department'
  };
  const chars={};
  function alphabet(src,dst){[...src].forEach((v,i)=>chars[v]=dst.split(' ')[i])}
  alphabet('абвгґдеєёжзиіїйклмнопрстуфхцчшщъыьэюя','a b v h g d e ie yo zh z y i i i k l m n o p r s t u f kh ts ch sh shch  y  e iu ia');
  alphabet('ђѓѕјљњћќўџҍ','đ gj dz j lj nj ć kj u dž e');
  alphabet('αβγδεζηθικλμνξοπρσςτυφχψω','a v g d e z i th i k l m n x o p r s s t y f ch ps o');
  alphabet('აბგდევზთიკლმნოპჟრსტუფქღყშჩცძწჭხჯჰ','a b g d e v z t i k l m n o p zh r s t u p k gh q sh ch ts dz ts ch kh j h');
  alphabet('աբգդեզէըթժիլխծկհձղճմյնշոչպջռսվտրցւփքօֆև','a b g d e z e y t zh i l kh ts k h dz gh ch m y n sh o ch p j r s v t r ts w p k o f ev');
  function roman(s,area=''){
    const uk=/[іїєґ]|київ/iu.test(s)||area==='UA'||area==='ukraine';
    const bg=area==='bulgaria'||area==='BG';
    return s.replace(/[\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Armenian}\p{Script=Georgian}]+/gu,part=>{
      const w=part.toLowerCase().normalize('NFD').replace(/\u0301/g,'').normalize('NFC').replace(/ου/g,'u').replace(/αι/g,'e').replace(/ει|οι/g,'i').replace(/ու/g,'u');
      let result=[...w].map((c,i)=>{
        if(uk&&!i&&'єїйюя'.includes(c))return ({є:'ye',ї:'yi',й:'y',ю:'yu',я:'ya'})[c];
        if(!uk&&'гийщъюя'.includes(c))return ({г:'g',и:'i',й:'y',щ:bg?'sht':'shch',ъ:bg?'a':'',ю:'yu',я:'ya'})[c];
        return chars[c]??c;
      }).join('');
      return part===part.toUpperCase()&&part!==part.toLowerCase()?result.toUpperCase():part[0]===part[0].toUpperCase()?result.charAt(0).toUpperCase()+result.slice(1):result;
    });
  }
  const dict=new Map();
  for(const [key,value] of Object.entries(words))dict.set(key,{word:value});
  for(const [code,list] of Object.entries(phrases))
    for(const term of [concept[code][0],...list.split('|')])if(!dict.get(term.toLowerCase())?.code)dict.set(term.toLowerCase(),{code});
  const terms=[...dict.keys()].sort((a,b)=>b.length-a.length).map(s=>s.replaceAll('.','\\.'));
  const match=new RegExp('(?<![\\p{L}\\p{M}])('+terms.join('|')+')(?![\\p{L}\\p{M}])','giu');
  function resolve(site,locale='EN'){
    if(typeof site==='string')site={name:site};
    const raw=String(site?.name||'').trim();
    const l=Math.max(0,language.indexOf(locale.toUpperCase()));
    const languageTag=language[l].toLowerCase();
    const native=site?.names?.[languageTag]||site?.['name:'+languageTag];
    if(typeof native==='string'&&native.trim()&&(!raw.match(/\d+/g)||String(raw.match(/\d+/g))===String(native.match(/\d+/g)))&&(!/[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(native)))return {text:native.trim(),raw,method:'Directory label'};
    const source=raw.replace(/^HOPITAL DE HAUTEPIERRE$/i,'Hôpital de Hautepierre').replace(/^HOPITAL CIVIL \/ NOUVEL HOPITAL CIVIL$/i,'Nouvel Hôpital Civil')
      .replace(/^CENTRE MEDICO-CHIRURGICAL ET OBSTETRICAL$/i,'CMCO · Medical, Surgical and Obstetric Centre')
      .replace(/^HUS SITE INSTITUT DE CANCEROLOGIE STRASBOURG EUROPE$/i,'HUS Strasbourg Europe Cancer Institute');
    const area=site?.countryKey||site?.country||(/[іїєґ]/iu.test(raw)?'UA':'');
    if(site?.road)return {text:address(raw,area),raw,method:'Road label'};
    let changed=false;
    const translated=source.replace(/(№|\bno\.?\s*(?=\d))\s*/gi, numbers[l]+' ')
      .replace(/(?<!universitäts|kinder|landes|kreis|geburts|zahn)(?<=\p{Ll})(krankenhaus|klinikum|klinik|sykehus|sjukhuset|sjukhus|keskussairaala|ziekenhuis|kórház)(?!\p{L})/giu,' $1')
      .replace(/^[«"„“]|[»"”]$/g,'').trim();
    let result=translated.replace(match,(word,term)=>{
      const item=dict.get(term.toLowerCase());
      if(!item)return word;
      changed=true;
      return item.code?concept[item.code][l]:item.word;
    });
    if(changed){
      result=result.replace(/[«»„“”"]/g,'').replace(/\s+/g,' ').trim();
      // Put the name before the service in English and German. Keep the entrance number attached.
      const names=Object.values(concept).map(c=>c[l]).sort((a,b)=>b.length-a.length);
      const start=names.find(s=>result.startsWith(s+' '));
      if(start){
        const brand=result.slice(start.length).trim().replace(/^(?:de |del |da |do |du |des |d’|d')/i,'');
        if((l===0||l===2)&&brand&&!/^(?:No\.|Nr\.|\d|for |of |named after |–|-|\(|[IVX]+$)/i.test(brand)&&!/[0-9]/.test(brand)){
          const [first,...rest]=brand.split(/\s+[-–]\s+/);
          result=[first+' '+start,...rest].join(' · ');
        }
      } else if(l!==0&&l!==2) {
        const end=names.find(s=>result.includes(' '+s)&&(!result.split(' '+s)[1]||result.split(' '+s)[1].startsWith(' '+numbers[l])));
        if(end){
          const [brand,suffix]=result.split(' '+end);
          result=end+' '+brand+suffix;
        }
      }
    }
    const text=roman(result,area)||raw;
    return {text,raw,method:changed&&text!==raw?'Translated terms':text!==raw?'Romanized name':'Directory name'};
  }
  function address(name,area){
    const labels={'вулиця':'Street','вул.':'Street','проспект':'Avenue','провулок':'Lane','площа':'Square','бульвар':'Boulevard','набережна':'Embankment','шосе':'Highway','міст':'Bridge','улица':'Street','переулок':'Lane','площадь':'Square','набережная':'Embankment','οδός':'Street','λεωφόρος':'Avenue','район':'District','озеро':'Lake','річка':'River'};
    return roman(String(name||'').replace(/(?<!\p{L})(вулиця|вул\.|проспект|провулок|площа|бульвар|набережна|шосе|міст|улица|переулок|площадь|набережная|οδός|λεωφόρος|район|озеро|річка)(?!\p{L})/giu,x=>labels[x.toLowerCase()]).replace(/^(Street|Avenue|Lane|Square|Bridge|Lake) ([^,0-9]+)/,(_,s,t)=>t.trim()+' '+s+' '),area||(/[іїєґ]|вулиця/iu.test(name)?'UA':'')).trim();
  }
  function place(p){
    const en=[p['name:en'],p.name_en,p['name:latin'],p.name_int].find(v=>v&&!/[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Georgian}\p{Script=Armenian}]/u.test(v));
    return en||address(p.name,p['name:uk']===p.name?'UA':'');
  }
  const name=(site,l)=>resolve(site,l).text;
  return {resolve,name,roman,address,place};
}
window.VigiaNames=directoryNames();
