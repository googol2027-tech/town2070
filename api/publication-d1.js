import { trackGeminiInteraction } from "../lib/gemini-usage.js";
const iso=()=>new Date().toISOString();
const SEOUL_DATE_FORMATTER=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"});
function koreaDate(){return SEOUL_DATE_FORMATTER.format(new Date());}
function parseJson(raw){let s=String(raw||"").trim().replace(/^\x60\x60\x60(?:json)?\s*/i,"").replace(/\s*\x60\x60\x60$/,"").replace(/,\s*([}\]])/g,"$1");try{return JSON.parse(s)}catch{const a=s.indexOf("{"),b=s.lastIndexOf("}");if(a>=0&&b>a)return JSON.parse(s.slice(a,b+1).replace(/,\s*([}\]])/g,"$1"));throw new Error("Gemini JSON 응답을 해석하지 못했습니다.");}}
function stripEditionMetadata(value){return String(value||"").replace(/\r\n?/g,"\n").split("\n").filter(line=>!/TOWN\s*2070\s*[-–—]?\s*EDITION\s*:/i.test(line)).join("\n").replace(/\n{3,}/g,"\n\n").trim();}
function containsEditionMetadata(value){return /TOWN\s*2070\s*[-–—]?\s*EDITION\s*:/i.test(String(value||""));}
async function readAssetJson(env,path){try{const response=await env.ASSETS.fetch(new Request("https://town2070.internal"+path));if(!response.ok)return null;return await response.json();}catch{return null;}}
async function staticLibrary(env){
 const catalog=await readAssetJson(env,"/books/catalog.json"),entries=Array.isArray(catalog?.books)?catalog.books:[];
 const books=await Promise.all(entries.map(async entry=>{const path=entry.file||("/books/"+encodeURIComponent(entry.id)+".json");const book=await readAssetJson(env,path);return book?{...book,...entry,content:book.content||""}:null;}));
 return books.filter(Boolean);
}
async function staticPublications(env){const item=await readAssetJson(env,"/publications/publication-first-issue-2070.json");return item?[{...item,published:true}]:[];}
function mergeById(primary,secondary){const map=new Map();for(const item of [...primary,...secondary])if(item?.id)map.set(item.id,item);return [...map.values()];}
const topics=[
 {category:"철학",title:"동서양 철학사",focus:"고대 그리스부터 현대 서양 철학까지, 인도·중국·한국·일본을 포함한 동양 철학의 흐름을 시대별로 비교한다. 주요 철학자, 핵심 개념, 학파 간 논쟁, 동서양 사상의 교류를 다루는 입문서"},
 {category:"수학",title:"교육 수학: 중학교부터 대학 기초까지",focus:"중학교 1·2·3학년, 고등학교 1·2·3학년, 대학 기초 수학 순서로 핵심 개념·대표 공식·개념 간 연결·기초 예제를 요약하는 학습 참고서"},
 {category:"과학",title:"빅히스토리: 우주의 탄생에서 특이점 이전까지",focus:"빅뱅과 우주 진화, 별과 원소의 탄생, 태양계와 지구, 생명의 기원과 진화, 인류의 출현, 농업혁명, 문명과 과학기술의 발전, 산업혁명, 디지털 시대까지 우주의 역사와 인류사를 하나의 시간축으로 연결"},
 {category:"철학",title:"AI 정렬과 윤리학",focus:"인공지능 정렬 문제, 가치 다원성, 책임과 권리, 공정성, 설명 가능성, 인간의 통제, 거버넌스와 안전 윤리를 철학적·기술적으로 분석"},
 {category:"과학",title:"과학·철학·사고 실험 사전",focus:"과학과 철학의 핵심 개념, 대표 사고 실험, 제안 배경, 논증 구조, 비판과 현대적 의미를 사전식 항목으로 정리"},
 {category:"공학",title:"공학 기초",focus:"시스템 사고, 설계 과정, 수학·물리 기반, 재료, 에너지, 회로, 구조, 제어, 컴퓨터, 안전·신뢰성·윤리의 기초를 설명하는 통합 입문서"},
 {category:"의학",title:"의학 개론",focus:"인체의 구조와 기능, 질병의 원리, 진단과 치료의 기본 개념, 예방의학, 공중보건, 근거중심의학과 의료윤리를 설명하는 교육용 입문서. 개인별 진단이나 치료 지시가 아닌 일반 지식으로 작성"}
];
export async function runPublicationGeneration(env){
 const date=koreaDate(),monday=new Date(date+"T00:00:00Z");
 if(monday.getUTCDay()!==1)return{success:true,skipped:true,reason:"not-monday",date};
 if(!env.GEMINI_API_KEY)throw new Error("GEMINI_API_KEY가 없습니다.");
 const row=await env.DB.prepare("SELECT config_json FROM app_settings WHERE id=1").first();
 let config={};try{config=JSON.parse(row?.config_json||"{}")}catch{}
 const citizens=Array.isArray(config.citizens)?config.citizens.slice(0,50):[];
 if(!citizens.length)throw new Error("등록된 시민이 없습니다.");
 const archive=config.archive&&typeof config.archive==="object"?config.archive:{};
 const [baseLibrary,basePublications]=await Promise.all([staticLibrary(env),staticPublications(env)]);
 const publications=mergeById(basePublications,Array.isArray(archive.publications)?archive.publications:[]);
 const library=mergeById(baseLibrary,Array.isArray(archive.library)?archive.library:[]);
 if(publications.some(x=>x.autoWeek===date)&&library.some(x=>x.autoWeek===date))return{success:true,skipped:true,reason:"already-published",date};
 const profiles=citizens.map(c=>({name:String(c.name||"").slice(0,40),job:String(c.job||"").slice(0,80),personality:String(c.personality||"").slice(0,300),bio:String(c.bio||"").slice(0,300),interests:String(c.likes||"").slice(0,120)}));
 const epoch=Date.parse("2026-12-07T00:00:00Z"),weekIndex=Math.max(0,Math.floor((Date.parse(date+"T00:00:00Z")-epoch)/604800000)),topic=topics[weekIndex%topics.length];
 const nextIssue=Math.max(0,...publications.map(x=>Number(String(x.issueNo||"").match(/\d+/)?.[0]||0)))+1;
 const prompt="당신은 TOWN 2070의 편집자이자 전문 교양서 저자입니다. 기준 발행일은 "+date+"입니다. 다음 JSON 객체 하나만 출력하세요. 코드펜스 금지. 시민 간행물은 등록 시민 프로필을 바탕으로 한 완결된 한국어 글(에세이/시/SF 단편/독립 기사 중 적합한 장르, 500~900자)입니다. 필자는 제공된 시민 이름 중 한 명만 사용합니다. 전문 서적은 아래 주제를 정확하고 깊이 있게 설명하는 한국어 교양 전문서입니다. 주제: "+topic.category+" / "+topic.title+". 집필 초점: "+topic.focus+". 전문 서적의 description 필드에는 독립된 첫 페이지인 책 소개를 300자 이상 작성하고, content 필드는 목차로 시작한 뒤 주제에 맞는 장·절과 개념 정의·역사적 맥락·대표 사례·요약을 구성하세요. content 본문은 공백 포함 최소 5,000자 이상, 권장 6,000~8,000자로 작성하세요. 최대 150쪽을 넘기지 말고, 분량을 채우려고 같은 내용을 반복하지 마세요. 본문은 각 쪽을 '제 n쪽. 제목' 형식으로 구분하고, 장 제목은 해당 장의 첫 페이지 바로 앞에 '제n장. 장 제목'으로 표시하세요. 교육 수학은 중1~중3, 고1~고3, 대학 기초 수학 순서로 배치하세요. 빅히스토리는 우주 탄생부터 인류 역사까지 연대기적으로 서술하세요. 사실과 해석을 구분하고, 불확실하거나 논쟁 중인 내용은 단정하지 마세요. 타운 세계관의 허구 설정과 현실 지식을 구분하세요. 본문·제목·목차 어디에도 TOWN2070-EDITION 형식의 판본 메타데이터나 내부 식별자를 출력하지 마세요. 형식: {\"publication\":{\"genre\":\"에세이\",\"author\":\"등록 시민 이름\",\"title\":\"글 제목\",\"content\":\"완결된 글\"},\"book\":{\"title\":\"책 제목\",\"author\":\"TOWN 2070 전문 편집부\",\"category\":\""+topic.category+"\",\"description\":\"책 소개\",\"content\":\"서문\\n...\\n목차\\n...\\n제1장. ...\\n...\\n맺음말\\n...\"}}. 등록 시민 프로필: "+JSON.stringify(profiles);
 const {GoogleGenAI}=await import("@google/genai");
  const ai=new GoogleGenAI({apiKey:env.GEMINI_API_KEY});
 const interaction=await trackGeminiInteraction(env,ai,{
  model:"gemini-3.5-flash-lite",store:false,input:prompt,
  response_format:{type:"text",mime_type:"application/json",schema:{
   type:"object",properties:{
    publication:{type:"object",properties:{genre:{type:"string"},author:{type:"string"},title:{type:"string"},content:{type:"string"}},required:["author","title","content"]},
    book:{type:"object",properties:{title:{type:"string"},author:{type:"string"},category:{type:"string"},description:{type:"string"},content:{type:"string"}},required:["title","content"]}
   },required:["publication","book"]
  }},
  generation_config:{max_output_tokens:10000,thinking_level:"medium"}
 },"weekly_publication");
 const generated=parseJson(interaction.output_text||""),pub=generated?.publication,book=generated?.book,allowed=new Set(citizens.map(c=>String(c.name||"").trim()));
 if(!pub||!allowed.has(String(pub.author||"").trim())||!String(pub.title||"").trim()||String(pub.content||"").trim().length<250)throw new Error("시민 간행물 검증에 실패했습니다.");
 const publicationContent=stripEditionMetadata(pub.content),bookContent=stripEditionMetadata(book?.content),publicationTitle=stripEditionMetadata(pub.title),bookTitle=stripEditionMetadata(book?.title),bookDescription=stripEditionMetadata(book?.description||topic.focus);
 if([publicationContent,publicationTitle,bookContent,bookTitle,bookDescription].some(containsEditionMetadata))throw new Error("간행물에 허용되지 않는 판본 메타데이터가 포함되어 있습니다.");
 if(publicationContent.length<250||!publicationTitle||[...publicationContent.matchAll(/(?:^|\n)제\s*\d+\s*쪽[.．]/g)].length>50)throw new Error("시민 간행물의 분량 또는 페이지 형식이 올바르지 않습니다.");
 const bookPageCount=[...bookContent.matchAll(/(?:^|\n)제\s*\d+\s*쪽[.．]/g)].length;
 const hasBookIntro=/책 소개|서문|들어가며/.test(bookDescription)||/책 소개|서문|들어가며/.test(bookContent);
 const hasTableOfContents=/목차|차례/.test(bookContent);
 const bookValidationIssues=[];
 if(!book)bookValidationIssues.push("전문 서적 객체 누락");
 if(!bookTitle)bookValidationIssues.push("책 제목 누락");
 if(bookDescription.length<200)bookValidationIssues.push("책 소개 200자 미만");
 if(bookContent.length<5000)bookValidationIssues.push("본문 5,000자 미만");
 if(bookPageCount>150)bookValidationIssues.push("본문 150쪽 초과");
 if(!hasBookIntro)bookValidationIssues.push("책 소개 또는 서문 누락");
 if(!hasTableOfContents)bookValidationIssues.push("목차 누락");
 if(bookValidationIssues.length)throw new Error("전문 서적 검증 실패: "+bookValidationIssues.join(", "));
 const publication={id:"publication-"+date,date,autoWeek:date,issueNo:nextIssue+"호",coverUrl:"",genre:String(pub.genre||"에세이").slice(0,30),author:String(pub.author).trim().slice(0,40),title:publicationTitle.slice(0,160),content:publicationContent.slice(0,200000),published:true,aiGenerated:true};
 const professionalBook={id:"professional-book-"+date,autoWeek:date,title:bookTitle.slice(0,160),author:String(book.author||"TOWN 2070 전문 편집부").trim().slice(0,100),coverUrl:"",category:String(book.category||topic.category).trim().slice(0,60),description:bookDescription.slice(0,500),content:bookContent.slice(0,300000),published:true,aiGenerated:true};
 const next={...config,archive:{...archive,publications:[...publications,publication].slice(-1000),library:[...library,professionalBook].slice(-500)}};
 const resultWrite=await env.DB.prepare("UPDATE app_settings SET config_json=?,updated_at=? WHERE id=1").bind(JSON.stringify(next),iso()).run();
 if(!Number(resultWrite.meta?.changes||0))throw new Error("도서관 설정 저장에 실패했습니다.");
 return{success:true,date,publication:publication.title,issueNo:publication.issueNo,book:professionalBook.title,category:professionalBook.category};
}