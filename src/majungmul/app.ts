// @ts-nocheck
/* reference/majungmul-app.html 의 <script> 로직을 옮긴 모듈.
   원본 함수·상태(S, M, UI, IND …)·data-act 동작을 그대로 유지한다. */
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { mountNaverPublish } from './naver-publish';
import { mountOfficialPublish, officialLinkMap, preferOfficialMedia, publishOfficialSelected, resetOfficialPublish, savedOfficialMode, youtubeAnswered } from './official-publish';
import { promotionImagesHtml, mountPromotionImages, hydratePromotionImages, handlePromotionImageAction, promotionPublishMedia, serializePromotionImages, promotionImageKey, currentPromotionImages } from './promotion-images';
import { createAiSample, getAiConfiguration, resolveAiProvider, saveAiPreference } from '@/lib/ai/client';
import { OWNER_PROMOTION_VOICE } from '@/lib/ai/promotion-voice';
import { buildPhotoPreparationPrompt, applyPreparationText } from '@/lib/ai/photo-preparation';
import { MAX_PROMOTION_PHOTOS, PROVIDER_LABELS } from '@/lib/ai/contracts';
import { buildPhotoPromotionPrompt, buildPhotoRevisionPrompt, photoDraftQuality, formatPhotoDrafts, createGenerationGate } from '@/lib/ai/photo-promotion';
import { buildMenuImportPrompt, menuReviewItems, parseMenuPrice, applyMenuImport } from '@/lib/ai/menu-import';
import { clearMediaStudio, handleMediaAction, mediaStudioHtml, mountMediaCards, promotionBrief } from './media-studio';
import { completedShorts, shortsStudioHtml, shortsStudioSnapshot } from './shorts-studio';
import { KAKAO_CHANNEL_URL } from '@/guide/channels';
import { installPublicHeader, publicHeaderMarkup } from '@/site/header';
import { publicFooterMarkup } from '@/site/footer';
import { eulReul, eunNeun } from './korean';
import { exampleDrafts, examplePhotoPreparation, exampleRewrite } from './example-flow';
import { approveChannelList, createV2Done, createV2Idea, createV2Making, createV2Photo, createV2Publish, createV2Review, createV2Shorts, devV2PreviewPlace, devV2State, formatMemberQuota, syncUiVersion, v2ListChannel, v2ResumeSummary } from './create-v2';
import { v2AppNav, viewV2Home, v2WhenLabel } from './app-v2';
import { V2_BAN_SUGGEST, v2DefaultHours, v2EmptyHours, v2FirstEmptyStep, v2HoursSentence, v2ParseHours, v2ShopSteps, viewV2Fill, viewV2Store, viewV2StorePanel } from './store-v2';
import { v2Icon } from './v2-icons';
import { viewV2LibAdd, viewV2Library } from './library-v2';
import { viewV2Post, viewV2Status } from './status-v2';

import { listMemberFiles, memberFileUrl, setMediaAccount, uploadMemberFile } from '@/lib/member-media-client';
import { mountMemberMediaLibrary, refreshMemberMediaLibrary } from './member-media-library';

let started=false;
let officialAccountScope=null,officialFlowScope=null;
export function startMajungmul(){
if(started)return;started=true;
installPublicHeader();

'use strict';

// 무료사용(?mode=guest), 예시사용(?mode=example), 그 외 로그인 화면·회원사용.
const entryMode=new URLSearchParams(window.location.search).get('mode');
syncUiVersion();
const freeMode=entryMode==='guest';
const exampleMode=entryMode==='example';
const guestMode=freeMode;
function ensureFreeKey(){
  const name='mj_free_key';
  let key='';
  try{key=localStorage.getItem(name)||'';}catch(_){}
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)){
    key=(window.crypto&&crypto.randomUUID)?crypto.randomUUID():'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;const v=c==='x'?r:(r&0x3|0x8);return v.toString(16);});
    try{localStorage.setItem(name,key);}catch(_){}
  }
  document.cookie=name+'='+encodeURIComponent(key)+'; Path=/; Max-Age=31536000; SameSite=Lax';
  return key;
}
const freeKey=freeMode?ensureFreeKey():'';
const stateKey=freeMode?'gk2-free:'+freeKey+':state':'gk2-state';
const materialsKey=freeMode?'gk2-free:'+freeKey+':mats':'gk2-mats';
const workspaceStorage=()=>localStorage;

/* =========================================================
   고정 데이터
   ========================================================= */
/* 많이 쓸 업종 순서 (소상공인실태조사 2024: 숙박·음식점 79.6만 개, 도·소매 210만 개 중 동네 매장, 교육·개인서비스) */
const IND_ORDER=['restaurant','cafe','academy','beauty','retail','hospital'];
// DB industries.status 가 active 인 업종만 화면에 보여요. 응답 전에는 병원을 숨긴 목록을 씁니다.
let IND_VISIBLE=['restaurant','cafe','academy','beauty','retail'];
function visibleIndustries(){return IND_VISIBLE.filter(k=>IND[k]);}
const IND = {
  restaurant:{label:'음식점',desc:'한식·분식·고깃집·치킨 등',item:'메뉴',itemPh:'예) 돼지국밥',sheet:'메뉴판',postHour:[11,0],
    req:[{k:'food',label:'음식 종류',type:'one',options:['한식','분식','고기·구이','중식','일식','양식','치킨·호프','기타']},
         {k:'service',label:'이용 방법',type:'multi',options:['매장 식사','포장','배달','예약','단체석','주차 가능']}],
    extra:[['origin','대표 재료 원산지','예) 국내산 한돈'],['parkingInfo','주차 안내','예) 매장 앞 3대'],['group','단체·회식','예) 최대 20명, 룸 1개']],
    strengthsEx:['직접 우린 육수','국내산 재료만 써요','혼밥하기 편한 자리','양이 넉넉해요','15년 같은 자리'],
    topics:[{title:'대표 메뉴 다시 알리기',why:'첫 방문 손님은 대표 메뉴부터 찾아요',tag:'메뉴',kind:'메뉴'},{title:'재료 손질 과정 보여주기',why:'정성은 과정에서 드러나요',tag:'과정',kind:'과정'},{title:'점심·저녁 이용 안내',why:'시간대 검색 손님을 잡아요',tag:'안내',kind:'공간'}],
    questions:['가장 손이 많이 가는 메뉴는 뭐예요? 어떤 과정이 있어요?','재료는 어디서, 어떻게 고르세요?','단골손님이 가장 많이 시키는 메뉴와 그 이유는요?','가게를 처음 열게 된 이야기를 들려주세요.'],
    aud:['동네 직장인 점심','가족 외식','회식·모임','혼밥','포장 손님'],why:['새 메뉴','이번 주만','할인·혜택','예약·단체','포장·배달','오늘의 추천'],
    banned:['최고','1등','무조건','인생 맛집']},
  cafe:{label:'카페',desc:'커피·디저트·베이커리·브런치',item:'메뉴',itemPh:'예) 유자 라떼',sheet:'메뉴판',postHour:[14,30],
    req:[{k:'cafeType',label:'카페 성격',type:'multi',options:['커피 전문','디저트·베이커리','브런치','공부·작업하기 좋은','테이크아웃 위주']},
         {k:'space',label:'공간 특징',type:'multi',options:['넓은 좌석','콘센트','창가 자리','반려동물 동반','주차 가능','단체석']}],
    extra:[['beans','원두·재료','예) 매주 직접 로스팅'],['seats','좌석 수','예) 1층 18석'],['parkingInfo','주차 안내','예) 주차 불가, 역 3번 출구 5분']],
    strengthsEx:['직접 굽는 디저트','매주 직접 로스팅','직접 담근 수제청','조용한 작업 공간','오후 햇살 드는 창가'],
    topics:[{title:'이번 주 시즌 음료 소개',why:'계절이 바뀔 때 새 메뉴를 알리기 좋아요',tag:'메뉴',kind:'메뉴'},{title:'재료를 고르는 기준',why:'정성은 과정에서 드러나요',tag:'과정',kind:'과정'},{title:'자리·분위기 소개',why:'처음 오는 손님이 가장 궁금해해요',tag:'공간',kind:'공간'}],
    questions:['손님이 모르는, 메뉴 하나에 들어가는 정성이나 과정이 있나요?','원두나 재료는 어떤 기준으로 고르세요?','단골손님이 가장 많이 시키는 메뉴와 그 이유는요?','가게 자리 중에 사장님이 제일 좋아하는 곳은 어디고 왜예요?'],
    aud:['혼자 오는 손님','친구·연인','동네 직장인','가족','공부·노트북'],why:['새 메뉴','이번 주만','할인·혜택','예약 받아요','포장 가능','오늘의 추천'],
    banned:['최고','1등','무조건','인생 카페']},
  academy:{label:'학원·교습소',desc:'보습·입시·영어·코딩·예체능',item:'수업',itemPh:'예) 중등 수학 주 2회',sheet:'수강료표',postHour:[20,30],itemOptional:true,
    req:[{k:'subject',label:'과목',type:'multi',options:['국어','영어','수학','과학','사회','논술','코딩','예체능','기타']},
         {k:'grade',label:'대상',type:'multi',options:['유아','초등 저학년','초등 고학년','중등','고등','성인']},
         {k:'style',label:'수업 방식',type:'multi',options:['소수정예','1:1','개별 진도','내신 대비','수능 대비','특강']},
         {k:'consult',label:'상담 방법',type:'multi',options:['전화','방문','카톡','레벨 테스트']}],
    extra:[['curriculum','커리큘럼','예) 개념 → 유형 → 서술형'],['schedule','시간표','예) 월수 17:00, 화목 19:00'],['teacher','선생님 소개','예) 원장 직강, 수학 교육 12년'],['phone','상담 전화','예) 02-000-0000']],
    strengthsEx:['원장 직강','한 반 6명 이하','매주 학부모 피드백','자체 교재','오답 클리닉'],
    topics:[{title:'이번 달 수업 모습 소개',why:'학부모는 수업이 실제로 어떻게 진행되는지 궁금해해요',tag:'수업',kind:'과정'},{title:'선생님 소개',why:'학원을 고를 때 선생님이 가장 큰 기준이에요',tag:'선생님',kind:'사람'},{title:'상담 때 자주 받는 질문',why:'미리 답해두면 상담 문의가 쉬워져요',tag:'FAQ',kind:'공간'}],
    questions:['우리 학원 수업이 다른 곳과 가장 다른 점은 뭐예요?','학생이 달라졌던 기억에 남는 순간이 있나요? (이름·점수는 빼고)','학부모님이 상담 때 가장 많이 묻는 질문은요?','수업 자료는 어떻게 준비하세요?'],
    aud:['학부모','초등','중등','고등','처음 상담하는 분'],why:['신규 모집','특강 개설','상담 예약','시험 대비','레벨 테스트','수업 공개'],
    banned:['성적 보장','합격 보장','100% 합격','무조건','최고','1등','전국 최고']},
  beauty:{label:'미용·뷰티',desc:'헤어·네일·피부·속눈썹',item:'시술',itemPh:'예) 남성 커트',sheet:'가격표',postHour:[21,0],
    req:[{k:'field',label:'분야',type:'multi',options:['헤어','네일','피부·에스테틱','속눈썹·눈썹','왁싱','메이크업']},
         {k:'booking',label:'예약 방법',type:'multi',options:['네이버 예약','전화','카톡','인스타 DM','당일 방문']}],
    extra:[['designer','디자이너·원장','예) 원장 1인샵, 경력 12년'],['product','쓰는 제품','예) 저자극 펌제'],['parkingInfo','주차 안내','예) 건물 지하 1시간 무료']],
    strengthsEx:['1:1 예약제','원장이 직접 시술','두피 상담 후 시술','조용한 1인샵','시술 후 관리법 안내'],
    topics:[{title:'이번 시즌 추천 스타일',why:'계절이 바뀌면 스타일을 바꾸려는 손님이 많아요',tag:'스타일',kind:'메뉴'},{title:'시술 과정 보여주기',why:'과정을 보면 믿고 예약해요',tag:'과정',kind:'과정'},{title:'예약 방법·빈 시간 안내',why:'이번 주 빈 시간을 알리면 예약이 쉬워져요',tag:'예약',kind:'공간'}],
    questions:['손님들이 가장 많이 요청하는 시술은 뭐고, 사장님만의 방식이 있나요?','시술할 때 꼭 지키는 원칙이 있나요?','기억에 남는 손님 반응이 있었나요? (얼굴·이름 빼고)','쓰는 제품은 어떤 기준으로 고르세요?'],
    aud:['직장인 퇴근 후','학생','첫 방문 손님','단골 손님','남성 손님'],why:['이번 주 빈 시간','신규 할인','시즌 스타일','이벤트','예약 받아요','새 디자이너'],
    banned:['최고','1등','무조건','치료','완치','부작용 없는','100% 효과']},
  retail:{label:'동네 가게',desc:'꽃집·옷가게·소품·반찬가게',item:'상품',itemPh:'예) 꽃다발 (중)',sheet:'가격표',postHour:[12,0],
    req:[{k:'goods',label:'파는 것',type:'multi',options:['꽃·식물','옷·잡화','소품·문구','반찬·식료품','빵·디저트','기타']},
         {k:'buy',label:'사는 방법',type:'multi',options:['매장 방문','전화 주문','배송','픽업 예약','선물 포장']}],
    extra:[['newArrival','새 상품 들어오는 날','예) 매주 화·금'],['delivery','배송 범위','예) 동네 3km 무료'],['parkingInfo','주차 안내','예) 가게 앞 잠깐 정차 가능']],
    strengthsEx:['매일 새로 들어오는 상품','선물 포장 무료','동네 무료 배송','사장님이 직접 고른 상품','단골 적립'],
    topics:[{title:'이번 주 새로 들어온 상품',why:'새 상품은 단골이 다시 들르는 이유예요',tag:'신상품',kind:'메뉴'},{title:'선물 추천',why:'선물 고민하는 손님이 검색을 많이 해요',tag:'선물',kind:'메뉴'},{title:'가게 둘러보기',why:'처음 오는 손님은 분위기를 먼저 봐요',tag:'공간',kind:'공간'}],
    questions:['이번 주 들어온 것 중 사장님이 가장 추천하는 건요?','상품은 어떤 기준으로 고르세요?','손님들이 선물로 가장 많이 사가는 건요?','가게를 열게 된 이야기를 들려주세요.'],
    aud:['선물 고르는 분','동네 단골','직장인','가족','처음 오는 손님'],why:['새 상품','이번 주만','할인·혜택','선물 시즌','예약·픽업','오늘의 추천'],
    banned:['최고','1등','무조건']},
  hospital:{label:'병원',desc:'의원·클리닉·한의원·치과 등',item:'진료',itemPh:'예) 피부 레이저 상담',sheet:'진료 안내',postHour:[18,0],itemOptional:true,
    req:[{k:'medField',label:'진료분야',type:'multi',options:['피부·탈모','감기·알레르기','근골격','소화기','정신·신경','암·종양','여성·비뇨 질환','만성·심혈관','눈 질환','귀·코·목 질환','치아·구강']},
         {k:'medDept',label:'진료과목',type:'multi',options:['내과','소아과','피부과','이비인후과','정형외과','외과','가정의학과','신경외과','마취통증과','성형외과','산부인과','안과','정신의학과','비뇨의학과','신경과','재활의학과','흉부외과','영상의학과','치과','한의원']},
         {k:'specialist',label:'전문의여부',type:'one',options:['예','아니오']},
         {k:'nightHoliday',label:'야간/휴일',type:'multi',options:['야간진료','24시간진료','토요일진료','일요일진료','공휴일진료']},
         {k:'booking',label:'예약가능',type:'one',options:['가능','불가']}],
    extra:[['doctor','원장·의료진','예) 피부과 전문의, 진료 15년'],['insurance','보험·급여','예) 건강보험 적용'],['parkingInfo','주차 안내','예) 건물 지하 1시간 무료'],['phone','예약·문의 전화','예) 02-000-0000']],
    strengthsEx:['해당 분야 전문의 진료','대기 시간 짧은 예약제','야간·휴일 진료','친절한 설명','동네에서 오래 본 병원'],
    topics:[{title:'진료 과목·분야 소개',why:'처음 찾는 환자는 어떤 병을 보는지부터 확인해요',tag:'진료',kind:'공간'},{title:'의료진·전문의 소개',why:'병원을 고를 때 전문 여부가 큰 기준이에요',tag:'의료진',kind:'사람'},{title:'예약·야간 진료 안내',why:'방문 전 가장 많이 묻는 정보예요',tag:'안내',kind:'공간'}],
    questions:['우리 병원이 환자분들께 가장 자신 있는 진료는 뭐예요?','초진 환자가 가장 많이 묻는 질문은요?','야간·휴일 진료를 시작한 이유가 있나요?','진료할 때 꼭 지키는 원칙이 있나요?'],
    aud:['초진 환자','재진·관리 환자','직장인','아이 동반 보호자','근처 거주 환자'],why:['예약 안내','야간·휴일 진료','전문의 소개','건강 정보','검진·상담','새 진료 시작'],
    banned:['최고','1등','무조건','완치','완치 보장','치료 보장','100% 효과','부작용 없는','기적','무조건 낫']}
};
function reqStatus(p){p=p||S.profile;const T=IND[p.industry];
  if(!T) return {list:[{label:'업종',ok:false}],done:0,total:1,missing:[{label:'업종'}]};const f=p.fields||{};
  const list=[{label:'가게 이름',ok:!!p.name.trim()},{label:'동네',ok:!!p.area.trim()},{label:'영업시간',ok:!!p.hours.trim()}]
    .concat(T.req.map(r=>({label:r.label,ok:Array.isArray(f[r.k])?f[r.k].length>0:!!f[r.k]})))
    .concat(T.itemOptional?[]:[{label:T.item+'·가격',ok:p.menu.length>0}])
    .concat([{label:'차별점',ok:p.strengths.length>0}]);
  return {list,done:list.filter(x=>x.ok).length,total:list.length,missing:list.filter(x=>!x.ok)};}
const KINDS=['메뉴','공간','사람','과정','이벤트','후기','글'];
const CLICHES=['오감을 만족','인생 맛집','특별한 경험','놓치지 마세요','힐링 그 자체','강력 추천','남녀노소','입소문','정성 가득','완벽한','최상의','잊지 못할','행복한 시간','소중한 분들과','눈과 입이 즐거운','맛과 멋','퀄리티 높은','가성비 갑'];
const CTA_WORDS=['오세요','들러','방문','예약','주문','포장','상담','문의','전화','찾아','놀러','만나요','기다릴게요','기다리고'];
const CH=[
  {id:'blog',name:'네이버 블로그',mark:'N',color:'#2B8A00',method:'pc',how:'글을 복사해서 바로 붙여 넣어요',title:true,photo:true,perDay:1,len:[500,1100]},
  {id:'insta',name:'인스타그램',mark:'IG',color:'#C13584',method:'api',how:'서버에서 로그인 후 게시',title:false,photo:true,perDay:1,len:[60,320]},
  {id:'shorts',name:'유튜브 쇼츠',mark:'YT',color:'#C4302B',method:'api',how:'서버에서 로그인 후 쇼츠 게시',title:true,photo:true,perDay:1,len:[10,80]},
  {id:'threads',name:'스레드',mark:'@',color:'#16181D',method:'api',how:'서버에서 로그인 후 게시',title:false,photo:false,perDay:2,len:[40,220]},
  {id:'facebook',name:'페이스북 페이지',mark:'f',color:'#1877F2',method:'api',how:'서버에서 로그인 후 게시',title:false,photo:false,perDay:1,len:[60,350]},
  // 당근 채널 임시 숨김
  // {id:'daangn',name:'당근 비즈프로필',mark:'당',color:'#E8680C',method:'copy',how:'공식 연결 없음 · 복사해서 붙여넣기',title:true,photo:false,perDay:1,len:[60,350]},
  {id:'place',name:'플레이스 소식',mark:'P',color:'#1E7A4C',method:'linked',how:'블로그 새소식 연결로 자동 노출',title:false,photo:false,perDay:1}
];
const CHMAP=Object.fromEntries(CH.map(c=>[c.id,c]));
const GUIDE_FOR={blog:'/guide/accounts/naver-blog',place:'/guide/accounts/smartplace',insta:'/guide/accounts/instagram',threads:'/guide/accounts/threads',facebook:'/guide/accounts/facebook',shorts:'/guide/accounts/youtube'};
function guideMini(id,label){const href=GUIDE_FOR[id];return href?`<a class="mj-guide-mini" href="${href}">${label}</a>`:'';}
const DRAFT_CH=['blog','insta','shorts','threads','facebook'/*,'daangn'*/];
// 올리기에서 당근·플레이스 소식 임시 숨김. 기존 게시 기록용 CH 정보는 유지한다.
const UPLOAD_CH=['blog','insta','shorts','threads','facebook'/*,'daangn','place'*/];
const OFFICIAL_PLATFORM={insta:'instagram',threads:'threads',facebook:'facebook',shorts:'youtube'};
const OFFICIAL_CHANNEL={instagram:'insta',threads:'threads',facebook:'facebook',youtube:'shorts'};
const SNS_FIELDS=[
  {k:'insta',label:'인스타그램',ph:'예) https://instagram.com/store 또는 @store'},
  {k:'youtube',label:'유튜브',ph:'예) https://youtube.com/@store'},
  {k:'threads',label:'스레드',ph:'예) https://www.threads.net/@store'},
  {k:'facebook',label:'페이스북',ph:'예) https://facebook.com/store'},
  // {k:'daangn',label:'당근',ph:'예) 비즈프로필 주소 또는 가게명'},
  {k:'blog',label:'네이버 블로그',ph:'예) https://blog.naver.com/store'}
];
const emptySns=()=>Object.fromEntries(SNS_FIELDS.map(x=>[x.k,'']));
const DAY=864e5, ARCHIVE_DAYS=90;

/* =========================================================
   상태
   ========================================================= */
function baseState(){
  return {v:2,example:false,
    profile:{industry:'restaurant',name:'',area:'',hours:'',menu:[],strengths:[],tone:'warm',banned:IND.restaurant.banned.slice(),extra:{},fields:{},sns:emptySns()},setupDone:false,
    stories:[],posts:[],inbox:[],conn:{blog:true,insta:true,shorts:true,threads:true,facebook:false,place:false},
    pcOn:true,shortsAudited:false,placeStats:[],topics:null,qIndex:0,draftFlow:null,coverPhoto:null,coverOff:false};
}
function exampleState(){
  const s=baseState(); s.example=true;
  s.profile={industry:'cafe',name:'온기카페',area:'성수동',hours:'매일 10:00–21:00 · 브런치 토·일 10:00–14:00',
    menu:[{name:'유자 라떼',price:5800},{name:'아메리카노',price:4500},{name:'브런치 세트',price:13000}],
    strengths:['직접 담근 수제청 (유자·자몽·레몬)','오후 햇살 드는 창가 자리 6석','노트북 하기 좋은 조용한 분위기'],
    tone:'warm',banned:['최고','1등','무조건','인생 카페'],extra:{seats:'1층 18석',parkingInfo:'주차 불가, 성수역 3번 출구 도보 5분'},fields:{cafeType:['디저트·베이커리','커피 전문'],space:['창가 자리','콘센트']},sns:emptySns()};
  s.setupDone=true;
  s.stories=[{q:'창가 자리는 왜 따로 두셨어요?',a:'오후 3시쯤 햇살이 제일 예뻐서, 혼자 오시는 손님 자리로 비워둬요.',at:Date.now()-5*DAY}];
  return s;
}
let S=exampleMode?exampleState():baseState();
let M={};                 // 자료: id -> material
let UI={view:'home',flow:null,filter:'전체',modal:null,qDraft:'',qAsk:null,storeEdit:null,inboxOpen:false,authErr:''};
let AUTH={user:null,admin:false}; // {email,name} | null — 로컬 시연용 (추후 Supabase Auth로 교체)
let QUOTA=null; // 회원사용 {status,period,createLimit,editLimit,created,remaining,edits}
let FREE_QUOTA=null; // 무료사용 {limit,used,remaining}
let cap={db:null,uid:null,sample:null,dict:null};
let dictTarget=null;
let queueRunning=false;
let aiRefreshPromise=null;
const generationGate=createGenerationGate();
const menuGenerationGate=createGenerationGate();
const preparationGate=createGenerationGate();
let uploadVersion=0;

const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const won=n=>Number(n).toLocaleString('ko-KR')+'원';
const pad=n=>String(n).padStart(2,'0');
const dayKey=t=>{const d=new Date(t);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());};
const today=()=>dayKey(Date.now());
const fmtTime=t=>{const d=new Date(t);return (d.getMonth()+1)+'/'+d.getDate()+' '+pad(d.getHours())+':'+pad(d.getMinutes());};
const fmtDay=t=>{const d=new Date(t);return (d.getMonth()+1)+'월 '+d.getDate()+'일';};
const WD=['일','월','화','수','목','금','토'];
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
function toast(msg,undo){const t=$('#toast');if(!t)return;t.replaceChildren(document.createTextNode(msg));UI.undo=undo||null;if(undo){t.append(document.createTextNode(' · '));const b=document.createElement('button');b.type='button';b.dataset.act='undoToast';b.textContent='되돌리기';t.append(b);}t.hidden=false;clearTimeout(UI.toastT);UI.toastT=setTimeout(()=>{t.hidden=true;UI.undo=null;},2800);}

/* =========================================================
   저장 (상태 1개 문서 + 자료 1개당 1문서)
   ========================================================= */
let saveT=null,saving=false,pendingSave=false,savePromise=null,USE_RDS=false;
const matWriting=new Set(), matPending=new Set();
const AUTH_KEY='gk2-accounts', SESSION_KEY='gk2-session';
async function apiFetch(path,opts){
  const res=await fetch(path,Object.assign({credentials:'include',headers:{'content-type':'application/json'}},opts||{}));
  let data=null;try{data=await res.json();}catch(_){data=null;}
  return {res,data};
}
function isSeedShop(s){
  if(!s) return false;
  if(s.example) return true;
  const posts=Array.isArray(s.posts)?s.posts:[];
  if(posts.some(p=>p&&(p.example||p.id==='ex1'||p.id==='ex2'||p.id==='ex3'))) return true;
  const p=s.profile||{};
  const names=(p.menu||[]).map(m=>m&&m.name);
  return p.name==='온기카페'&&p.area==='성수동'&&names.includes('유자 라떼')&&names.includes('브런치 세트');
}
function stampAccount(){
  if(AUTH.user&&AUTH.user.email) S.accountEmail=AUTH.user.email;
}
function beginFreshShop(){
  const email=AUTH.user&&AUTH.user.email;
  S=baseState();
  S.seenLanding=true;
  if(email) S.accountEmail=email;
  UI.flow=null; UI.indPicked=false; UI.setupStep=1;
  M={};
  try{localStorage.setItem('gk2-mats','{}');}catch(_){}
  fixState();
}
function shopBelongsToUser(){
  return !!(AUTH.user&&AUTH.user.email&&S.accountEmail===AUTH.user.email&&!S.example);
}
function persist(immediate){
  if(exampleMode||UI.v2Preview) return true;
  stampAccount();
  let localSaved=true;
  try{workspaceStorage().setItem(stateKey,JSON.stringify(S));}catch(_){localSaved=false;}
  if(guestMode) return localSaved;
  clearTimeout(saveT);
  if(immediate) return saveState();
  saveT=setTimeout(saveState,600);
}
function serializeFlow(f){
  if(!f||f.stage==='done'||f.stage==='gen') return null;
  if(f.stage==='input'&&!(f.topic||'').trim()&&!(f.mats||[]).length&&!f.photoMat&&!f.drafts) return null;
  let copy;
  try{copy=JSON.parse(JSON.stringify(f));}catch(_){return null;}
  delete copy.photo; // data URL은 자료함 thumb로 복원
  delete copy.busy;
  delete copy.officialSubmitting;
  delete copy.genMsg;
  delete copy.preparing;
  if(copy.promotionImages)copy.promotionImages=serializePromotionImages(copy.promotionImages);
  return copy;
}
function restoreFlow(raw){
  if(!raw||typeof raw!=='object') return null;
  const f=Object.assign(newFlow(''), raw);
  if(f.stage==='gen') f.stage=f.drafts?'review':'input';
  if(f.stage==='done') return null;
  if(f.stage==='review'&&f.createStep!==3&&f.createStep!==4) f.createStep=2;
  f.busy=null; f.genMsg=null; f.preparing=false; f.officialSubmitting=false;
  if(f.photoMat&&M[f.photoMat]) f.photo=M[f.photoMat].thumb||null;
  else f.photo=null;
  return f;
}
function persistFlow(immediate){
  S.draftFlow=serializeFlow(UI.flow);
  return persist(immediate);
}
function restoreGuestShortsDraft(){
  try{
    const raw=sessionStorage.getItem('mj_guest_resume_state');
    const mats=sessionStorage.getItem('mj_guest_resume_mats');
    sessionStorage.removeItem('mj_next');
    sessionStorage.removeItem('mj_guest_resume_state');
    sessionStorage.removeItem('mj_guest_resume_mats');
    if(raw){const saved=JSON.parse(raw); if(saved&&saved.profile){S=saved;}}
    if(mats){const saved=JSON.parse(mats); if(saved&&typeof saved==='object') M=saved;}
    applyDraftFlowFromState();
    if(UI.flow){UI.flow.stage='review'; UI.flow.createStep=3; UI.view='create';}
  }catch(_){}
}
function applyDraftFlowFromState(){
  if(!S.draftFlow) return;
  const f=restoreFlow(S.draftFlow);
  if(f){UI.flow=f;if(!f.photoMat)applyCover(f);}
  else S.draftFlow=null;
}
async function saveState(){
  if(freeMode||exampleMode||UI.v2Preview) return true;
  if(AUTH.user&&isSeedShop(S)) beginFreshShop();
  stampAccount();
  try{localStorage.setItem('gk2-state',JSON.stringify(S));}catch(_){}
  if(!USE_RDS||!AUTH.user)return true;
  if(saving){pendingSave=true;return savePromise;}
  saving=true;
  const account=AUTH.user.id;
  savePromise=(async()=>{
    let ok=true;
    do{
      pendingSave=false;
      if(AUTH.user?.id!==account)return false;
      try{
        const {res,data}=await apiFetch('/api/shop/state',{method:'PUT',body:JSON.stringify({state:S})});
        ok=!!(res.ok&&data?.ok);
        if(!ok&&AUTH.user?.id===account)toast(data?.error||'클라우드 저장에 실패했어요');
      }catch(_){ok=false;if(AUTH.user?.id===account)toast('클라우드 저장에 실패했어요');}
    }while(pendingSave);
    return ok&&AUTH.user?.id===account;
  })().finally(()=>{saving=false;savePromise=null;});
  return savePromise;
}
async function saveMat(m){
  if(exampleMode||!m||!m.id)return;
  try{const all=JSON.parse(workspaceStorage().getItem(materialsKey)||'{}');all[m.id]=m;workspaceStorage().setItem(materialsKey,JSON.stringify(all));}catch(_){}
  if(guestMode||!USE_RDS||!AUTH.user)return;
  if(matWriting.has(m.id)){matPending.add(m.id);return;}
  matWriting.add(m.id);
  let saved=true;
  try{
    const {res,data}=await apiFetch('/api/shop/materials',{method:'PUT',body:JSON.stringify({id:m.id,data:m})});
    if(!res.ok||!data||!data.ok){
      saved=false;console.warn('[saveMat]', m.id, res.status, data);
      if(UI.view==='library') toast((data&&data.error)||'자료 클라우드 저장에 실패했어요');
    }
  }catch(_){
    saved=false;
    if(UI.view==='library') toast('자료 클라우드 저장에 실패했어요');
  }
  matWriting.delete(m.id);
  if(matPending.has(m.id)){matPending.delete(m.id);if(M[m.id])saveMat(M[m.id]);}
  return saved;
}
async function deleteMat(id){
  if(!exampleMode&&!guestMode&&USE_RDS&&AUTH.user){
    try{
      const {res,data}=await apiFetch('/api/shop/materials?id='+encodeURIComponent(id),{method:'DELETE'});
      if(!res.ok||!data?.ok){toast(data?.error||'자료 삭제에 실패했어요. 다시 시도해 주세요.');return false;}
    }catch(_){toast('자료 삭제에 실패했어요. 다시 시도해 주세요.');return false;}
  }
  delete M[id];photoFiles.delete(id);refreshMemberMediaLibrary();
  if(exampleMode)return true;
  try{const all=JSON.parse(workspaceStorage().getItem(materialsKey)||'{}');delete all[id];workspaceStorage().setItem(materialsKey,JSON.stringify(all));}catch(_){}
  return true;
}
function normalizeMats(raw){
  const out={};
  if(!raw||typeof raw!=='object')return out;
  Object.keys(raw).forEach(id=>{
    let d=raw[id];
    if(typeof d==='string'){try{d=JSON.parse(d);}catch(_){d=null;}}
    if(d&&typeof d==='object'&&!Array.isArray(d)) out[id]=d;
  });
  return out;
}
function cacheAccountShop(){
  try{localStorage.setItem('gk2-state',JSON.stringify(S));}catch(_){}
  try{localStorage.setItem('gk2-mats',JSON.stringify(M));}catch(_){}
}
async function loadCloudData(){
  if(!USE_RDS||!AUTH.user)return 'skip';
  const email=AUTH.user.email;
  S=baseState(); S.seenLanding=true; S.accountEmail=email; M={};
  let mode='fresh';
  try{
    const st=await apiFetch('/api/shop/state');
    if(st.res.ok&&st.data&&st.data.ok){
      let state=st.data.state;
      if(typeof state==='string'){try{state=JSON.parse(state);}catch(_){state=null;}}
      if(state&&state.profile&&!isSeedShop(state)){
        S=Object.assign(baseState(),state);
        S.accountEmail=email;
        S.example=false;
        fixState();
        mode='cloud';
      }
    }
  }catch(_){}
  try{
    const mats=await apiFetch('/api/shop/materials');
    if(mats.res.ok&&mats.data&&mats.data.ok&&mats.data.materials){
      const cloud=normalizeMats(mats.data.materials);
      Object.keys(cloud).forEach(id=>{ if(cloud[id]&&cloud[id].example) delete cloud[id]; });
      M=cloud;
    }else M={};
    UI.libPreview={}; UI.libPreviewDone=false;
  }catch(_){ M={}; }
  cacheAccountShop();
  applyDraftFlowFromState();
  return mode;
}
async function loadIndustries(){
  try{
    const {res,data}=await apiFetch('/api/industries');
    if(!res.ok||!data||!data.ok||!Array.isArray(data.industries)) return;
    const ids=data.industries.filter(x=>x&&x.status==='active'&&IND[x.id]).map(x=>x.id);
    if(ids.length) IND_VISIBLE=ids;
  }catch(_){}
}
let DB_STATUS='unknown'; // ok | down | missing | unknown
let authGen=0;
async function probeRdsAuth(){
  const gen=authGen;
  DB_STATUS='unknown'; USE_RDS=false;
  try{
    const health=await apiFetch('/api/health/db');
    if(gen!==authGen) return USE_RDS;
    if(health.res.ok&&health.data&&health.data.ok){DB_STATUS='ok'; USE_RDS=true;}
    else if(health.res.status===503){DB_STATUS='missing';}
    else {DB_STATUS='down';}
  }catch(_){if(gen===authGen)DB_STATUS='down';}
  try{
    const {data}=await apiFetch('/api/auth/me');
    if(gen!==authGen) return USE_RDS;
    if(data&&data.db){USE_RDS=true; if(DB_STATUS!=='ok') DB_STATUS='ok';}
    if(data&&data.ok&&data.user){AUTH.user={id:data.user.id,email:data.user.email,name:data.user.name||''};AUTH.admin=!!data.admin;try{localStorage.setItem(SESSION_KEY,JSON.stringify(AUTH.user));}catch(_){}}
    else if(data&&data.db&&!data.user){AUTH.admin=false;saveSession(null);}
  }catch(_){}
  return USE_RDS;
}
async function loadFreeQuota(){
  if(!freeMode){FREE_QUOTA=null;return;}
  try{
    const {res,data}=await apiFetch('/api/free/quota');
    if(res.ok&&data&&data.ok&&data.quota) FREE_QUOTA=data.quota;
  }catch(_){}
}
async function loadQuota(){
  if(!USE_RDS||!AUTH.user){QUOTA=null;return;}
  try{
    const {res,data}=await apiFetch('/api/post/quota');
    if(res.ok&&data&&data.ok&&data.quota) QUOTA=data.quota;
  }catch(_){}
}
const PERIOD_LABEL={day:'오늘',week:'이번 주',month:'이번 달',year:'올해'};
function editCountOf(p){
  const from=QUOTA&&QUOTA.edits?QUOTA.edits[p.id]:null;
  return typeof from==='number'?from:(p.editCount||0);
}
function createLimitMessage(){
  if(!(USE_RDS&&AUTH.user)||!QUOTA) return null;
  const serviceRoom=(QUOTA.serviceGrants||[]).some(g=>g.status==='active'&&g.remaining>0);
  if(QUOTA.status!=='active'&&!serviceRoom) return '새 글 권한이 꺼져 있어요. 관리자에게 문의해 주세요.';
  if((QUOTA.remaining??0)<=0&&!serviceRoom){
    if(QUOTA.lifetime) return `글 세트는 ${QUOTA.createLimit}회까지 만들 수 있어요.`;
    const label=PERIOD_LABEL[QUOTA.period]||'이 기간';
    return `${label}에는 새 글을 ${QUOTA.createLimit}건까지 만들 수 있어요.`;
  }
  return null;
}
function editLimitMessage(p){
  if(!(USE_RDS&&AUTH.user)||!QUOTA||!p||p.example) return null;
  const cap=QUOTA.editCaps&&typeof QUOTA.editCaps[p.id]==='number'?QUOTA.editCaps[p.id]:null;
  if(cap==null){
    if(QUOTA.status!=='active') return '새 글 권한이 꺼져 있어 수정할 수 없어요.';
    if(editCountOf(p)>=QUOTA.editLimit) return `이 글은 ${QUOTA.editLimit}번까지 수정할 수 있어요.`;
    return null;
  }
  if(editCountOf(p)>=cap) return `이 글은 ${cap}번까지 수정할 수 있어요.`;
  return null;
}
function freeCreateLimitMessage(){
  if(freeMode&&FREE_QUOTA&&FREE_QUOTA.remaining<=0) return `무료 사용은 글 만들기를 ${FREE_QUOTA.limit}회까지 할 수 있어요.`;
  return null;
}
function blockNewPost(){
  const msg=freeCreateLimitMessage()||createLimitMessage();
  if(!msg) return false;
  toast(msg);
  return true;
}
function quotaLine(){
  if(freeMode&&FREE_QUOTA) return `<p class="xs muted">무료 사용 · 글 세트 ${FREE_QUOTA.used}/${FREE_QUOTA.limit}회 · 쇼츠 ${FREE_QUOTA.shortsUsed||0}/${FREE_QUOTA.shortsLimit||2}편${FREE_QUOTA.remaining<=0?' · <a href="/pricing">요금제 보기</a>':''}</p>`;
  if(!(USE_RDS&&AUTH.user)||!QUOTA) return '';
  return `<p class="xs muted">${formatMemberQuota(QUOTA)}</p>`;
}
function dbStatusLabel(){
  if(DB_STATUS==='ok'||USE_RDS) return '';
  if(DB_STATUS==='missing') return '잠시 후 다시 시도해 주세요.';
  if(DB_STATUS==='down') return '서버 DB에 연결되지 않았어요. 로컬이면 SSH 터널을 켜 주세요.';
  return '서버 DB 연결을 확인하는 중이에요.';
}

/* =========================================================
   이미지 처리 (코드만, AI 비용 없음)
   ========================================================= */
function loadImg(src){return new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=src;});}
function drawTo(img,max){const r=Math.min(1,max/Math.max(img.width,img.height));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*r));c.height=Math.max(1,Math.round(img.height*r));c.getContext('2d').drawImage(img,0,0,c.width,c.height);return c;}
function grayData(img,w,h){const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.drawImage(img,0,0,w,h);const d=x.getImageData(0,0,w,h).data;const g=new Float32Array(w*h);for(let i=0;i<w*h;i++)g[i]=0.299*d[i*4]+0.587*d[i*4+1]+0.114*d[i*4+2];return g;}
// 사진 지문(dHash): 9×8 흑백에서 옆 칸 밝기 비교 → 64비트
function dHash(img){const g=grayData(img,9,8);let bits='';for(let y=0;y<8;y++)for(let x=0;x<8;x++)bits+=g[y*9+x]>g[y*9+x+1]?'1':'0';let hex='';for(let i=0;i<64;i+=4)hex+=parseInt(bits.slice(i,i+4),2).toString(16);return hex;}
function hamming(a,b){if(!a||!b)return 64;let n=0;for(let i=0;i<16;i++){let v=parseInt(a[i],16)^parseInt(b[i],16);while(v){n+=v&1;v>>=1;}}return n;}
// 품질: 선명도(라플라시안 분산) × 밝기
function quality(img){const w=64,h=64,g=grayData(img,w,h);let sum=0;for(const v of g)sum+=v;const mean=sum/g.length;let lv=[];for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x;lv.push(4*g[i]-g[i-1]-g[i+1]-g[i-w]-g[i+w]);}const lm=lv.reduce((a,b)=>a+b,0)/lv.length;const varL=lv.reduce((a,b)=>a+(b-lm)*(b-lm),0)/lv.length;const sharp=varL/(varL+300);const bright=mean<45||mean>225?0.5:mean<70||mean>200?0.8:1;return Math.round(sharp*bright*100)/100;}
function dataUrlToBlob(u){const [h,b]=u.split(',');const mime=(h.match(/:(.*?);/)||[])[1]||'image/jpeg';const bin=atob(b);const arr=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);return new Blob([arr],{type:mime});}
async function photoBlob(src){if(src.startsWith('data:'))return dataUrlToBlob(src);return dataUrlToBlob(drawTo(await loadImg(src),1024).toDataURL('image/jpeg',0.85));}
// 예시 매장용 그림 사진(실제 사진 아님)
function demoPhoto(label,bg,fg){const c=document.createElement('canvas');c.width=640;c.height=480;const x=c.getContext('2d');x.fillStyle=bg;x.fillRect(0,0,640,480);x.fillStyle=fg;x.globalAlpha=.35;x.beginPath();x.arc(140,420,220,0,7);x.fill();x.beginPath();x.arc(560,60,150,0,7);x.fill();x.globalAlpha=1;x.fillStyle='rgba(255,255,255,.92)';x.fillRect(220,170,200,170);x.fillStyle=fg;x.fillRect(232,184,176,46);x.fillStyle='#16181D';x.font='bold 30px sans-serif';x.textAlign='center';x.fillText(label,320,400);x.font='16px sans-serif';x.fillText('예시 이미지',320,440);return c.toDataURL('image/jpeg',0.7);}
function exampleMats(){
  const now=Date.now();const mk=(o)=>Object.assign({id:uid(),src:'photo',status:'ready',quality:0.8,hash:null,group:null,rep:true,pinned:false,excluded:false,used:0,lastUsed:0,at:now-3*DAY,archived:false,ends:null,faces:false,facts:[],tags:[],example:true},o);
  const list=[
    mk({kind:'메뉴',menu:['유자 라떼'],summary:'유자 라떼 한 잔, 위에 유자 슬라이스',tags:['유자','라떼','겨울'],thumb:'/media/demo/yuja-latte.png',pinned:true}),
    mk({kind:'과정',menu:['유자 라떼'],summary:'유자를 직접 썰어 설탕과 병에 담는 모습',tags:['유자청','수제청','과정'],thumb:'/media/demo/yuja-preserve.png'}),
    mk({kind:'공간',menu:[],summary:'오후 햇살이 드는 창가 2인석',tags:['창가','햇살','자리'],thumb:'/media/demo/cafe-window.png',used:2,lastUsed:now-9*DAY}),
    mk({kind:'메뉴',menu:['브런치 세트'],summary:'브런치 세트: 토스트, 샐러드, 스크램블',tags:['브런치','주말'],thumb:demoPhoto('브런치 세트','#E9E2D3','#B9A27A')}),
    mk({kind:'후기',src:'text',menu:['유자 라떼'],summary:'후기: 창가 자리가 아늑하고 유자 라떼가 많이 달지 않아 좋았다',tags:['후기','창가','유자 라떼'],thumb:null}),
    mk({kind:'이벤트',summary:'지난 시즌 딸기 라떼',tags:['지난 시즌'],thumb:'/media/demo/yuja-latte.png',archived:true})
  ];
  return Object.fromEntries(list.map(m=>[m.id,m]));
}

function examplePosts(){
  const ms=Object.values(M);const find=k=>(ms.find(m=>m.summary.includes(k))||{}).id;
  const now=new Date();const at=(dAgo,h,mi)=>{const d=new Date(now);d.setDate(d.getDate()-dAgo);d.setHours(h,mi||0,0,0);return d.getTime();};
  const dr=(t,b)=>({title:t,body:b});
  const mk=(o)=>Object.assign({edited:false,approveSec:48,caught:0,appeal:4,example:true,whenMode:'rec'},o);
  return [
    mk({id:'ex1',topic:'창가 자리 소개',when:at(6,14,30),at:at(6,14,29),photoMat:find('창가'),mats:[find('창가'),find('후기')].filter(Boolean),channels:['blog','insta','threads','place'],appeal:5,
      status:{blog:{state:'done',text:'서버에서 올렸어요'},insta:{state:'done',text:'올라갔어요'},threads:{state:'done',text:'올라갔어요'},place:{state:'done',text:'소식 탭에 떴어요'}},
      drafts:{blog:dr('성수동 조용한 카페, 오후 3시 창가 자리 | 온기카페','오후 3시쯤 창가 자리에 햇살이 가장 예쁘게 들어와요.\n\n혼자 오시는 손님을 위해 창가 6석은 늘 비워둬요. 콘센트도 있어서 노트북 하시기 좋아요.\n\n영업시간은 매일 10:00–21:00예요. 편하게 들러주세요.'),insta:dr('','오후 3시, 창가 자리에 햇살이 들어와요.\n혼자 오셔도 편한 자리로 비워뒀어요.\n\n#성수동카페 #온기카페 #창가자리 #카공'),threads:dr('','오후 3시 창가 자리, 오늘도 햇살 좋아요. 혼자 오셔도 편하게 앉으세요.'),shorts:dr('',''),facebook:dr('',''),daangn:dr('','')}}),
    mk({id:'ex2',topic:'유자청 담그는 날',when:at(3,14,30),at:at(3,13,50),photoMat:find('유자를'),mats:[find('유자를'),find('유자 라떼 한')].filter(Boolean),channels:['blog','insta','shorts','daangn'],edited:true,approveSec:95,caught:1,appeal:5,
      status:{blog:{state:'done',text:'서버에서 올렸어요'},insta:{state:'done',text:'올라갔어요'},shorts:{state:'sched',text:'비공개 업로드 (심사 전)'},daangn:{state:'manual',text:'복사해서 붙여넣기'}},
      drafts:{blog:dr('직접 담그는 유자청, 유자 라떼가 되기까지 | 온기카페','오늘은 유자청을 담그는 날이에요.\n\n유자를 하나씩 직접 썰어 설탕과 함께 병에 담아요. 이 유자청으로 유자 라떼를 만들어요.\n\n유자 라떼는 5,800원이에요. 따뜻하게 한 잔 하러 오세요.'),insta:dr('','유자를 하나씩 직접 썰어요.\n이 유자청이 유자 라떼가 돼요. 5,800원\n\n#유자청 #수제청 #온기카페 #성수동카페'),shorts:dr('유자청 담그는 날 | 온기카페','유자를 하나씩 직접\n설탕과 함께 병에\n유자 라떼 5,800원'),threads:dr('',''),facebook:dr('',''),daangn:dr('[온기카페] 유자청 담갔어요','이웃분들, 오늘 유자청을 새로 담갔어요. 유자 라떼 5,800원, 포장도 돼요.')}}),
    mk({id:'ex3',topic:'주말 브런치 세트',when:at(-3,11,0),at:at(0,9,10),whenMode:'tom',photoMat:find('브런치'),mats:[find('브런치')].filter(Boolean),channels:['blog','insta','threads'],
      status:{blog:{state:'wait',text:'서버 발행 대기'},insta:{state:'sched',text:'예약됨'},threads:{state:'sched',text:'예약됨'}},
      drafts:{blog:dr('성수동 주말 브런치, 토·일 오전 10시부터 | 온기카페','주말 아침, 브런치 세트를 준비했어요.\n\n토스트와 샐러드, 스크램블이 함께 나와요. 브런치 세트는 13,000원이고, 토·일 10:00–14:00에만 주문하실 수 있어요.\n\n느긋한 주말 아침에 들러주세요.'),insta:dr('','토·일 오전만 나오는 브런치 세트예요.\n토스트, 샐러드, 스크램블. 13,000원\n\n#주말브런치 #성수동브런치 #온기카페 #브런치카페'),threads:dr('','주말 브런치 세트 토·일 10:00–14:00만 해요. 늦잠 자고 오셔도 돼요.'),shorts:dr('',''),facebook:dr('',''),daangn:dr('','')}})
  ];
}
/* =========================================================
   자료 올리기 → 즉시 처리 → 정리 대기열
   ========================================================= */
const coverCanvas=new Map();
const photoFiles=new Map();
async function storePhotoFile(id){
  const pending=photoFiles.get(id),m=M[id];
  if(!pending||!m||pending.saving||guestMode||exampleMode||AUTH.user?.id!==pending.accountId)return;
  pending.saving=true;
  try{
    await uploadMemberFile(pending.blob,{requestId:pending.requestId,materialId:id,role:'original',title:m.summary||'사진',sourceIds:[]},pending.accountId);
    if(AUTH.user?.id!==pending.accountId)return;
    m.fileSaved=true;m.fileError='';photoFiles.delete(id);refreshMemberMediaLibrary();
    await saveMat(m);
  }catch(e){if(AUTH.user?.id===pending.accountId){m.fileError=e.message;toast('사진 원본을 보관하지 못했어요. 자료함에서 다시 저장할 수 있어요.');}}
  finally{pending.saving=false;}
}
async function ingestFiles(files,forPost=false){
  const arr=[...files].slice(0,30);
  if(!arr.length)return [];
  if(!UI.photoBusy)toast(`${arr.length}장을 받았어요. 정리할게요`);
  let dup=0;const ids=[];
  for(let i=0;i<arr.length;i++){
    const f=arr[i];
    if(UI.photoBusy){
      showUpload(arr.length>1?`사진 ${i+1}/${arr.length}장을 올리고 있어요`:'사진을 올리고 있어요');
      await new Promise(resolve=>setTimeout(resolve,0));
      await paintSoon();
    }
    try{
      const url=URL.createObjectURL(f);let img;try{img=await loadImg(url);}finally{URL.revokeObjectURL(url);}
      const sheet=drawTo(img,forPost?1280:640);
      const thumb=sheet.toDataURL('image/jpeg',forPost?0.82:0.72);
      const hash=dHash(img), q=quality(img);
      const existing=Object.values(M).find(x=>x.src==='photo'&&!x.example&&!x.archived&&!x.excluded&&x.thumb===thumb);
      if(forPost&&existing){coverCanvas.set(existing.id,sheet);ids.push(existing.id);dup++;continue;}
      const m={id:uid(),src:'photo',kind:null,menu:[],summary:'',tags:[],facts:[],hash,quality:q,group:null,rep:true,pinned:false,excluded:false,used:0,lastUsed:0,at:Date.now(),archived:false,ends:null,faces:false,status:'pending',thumb};
      if(forPost){m.analysisOwner='promotion';m.status='manual';}
      // Keep deliberately selected photos separate, even when their compositions look similar.
      if(forPost)coverCanvas.set(m.id,sheet);
      M[m.id]=m; const saved=await saveMat(m);ids.push(m.id);
      if(!guestMode&&!exampleMode&&AUTH.user?.id&&saved!==false){
        photoFiles.set(m.id,{blob:f,requestId:crypto.randomUUID(),accountId:AUTH.user.id,saving:false});
        await storePhotoFile(m.id);
      }
    }catch(_){toast('열 수 없는 사진이 있어 건너뛰었어요');}
  }
  if(dup)toast(`이미 올린 동일한 사진 ${dup}장은 자료함의 사진을 사용해요.`);
  if(!forPost){render();runQueue();}
  return ids;
}
const LIBS={pdf:[pdfWorkerUrl]};
const loaded={};
/* CDN 대신 npm 패키지(pdfjs-dist, mammoth, xlsx)를 필요할 때 불러옴 */
const LIBMOD={};
async function loadLib(k){if(LIBMOD[k])return LIBMOD[k];LIBMOD[k]=k==='pdf'?await import('pdfjs-dist'):k==='docx'?await import('mammoth'):await import('xlsx');return LIBMOD[k];}
function extOf(f){return (f.name.split('.').pop()||'').toLowerCase();}
function isImageFile(f){return !!(f&&((f.type&&f.type.startsWith('image/'))||/^(jpe?g|png|webp|gif|bmp|heic|heif)$/.test(extOf(f))));}
async function ingestAny(files,forPost=false){
  const imgs=[],others=[];
  [...files].forEach(f=>{if(f.size>15*1024*1024){toast(`${f.name}은 15MB가 넘어서 건너뛰었어요`);return;}if(isImageFile(f))imgs.push(f);else others.push(f);});
  const ids=imgs.length?await ingestFiles(imgs,forPost):[];
  for(const f of others){
    const ext=extOf(f);
    try{
      if(ext==='pdf'){toast(`${f.name} 읽는 중…`);const lib=await loadLib('pdf');lib.GlobalWorkerOptions.workerSrc=LIBS.pdf[1];
        const doc=await lib.getDocument({data:await f.arrayBuffer()}).promise;const n=Math.min(doc.numPages,5);
        for(let i=1;i<=n;i++){const pg=await doc.getPage(i);const vp0=pg.getViewport({scale:1});const vp=pg.getViewport({scale:Math.min(2,1400/Math.max(vp0.width,vp0.height))});const c=document.createElement('canvas');c.width=vp.width;c.height=vp.height;await pg.render({canvasContext:c.getContext('2d'),viewport:vp}).promise;
          addDocPage(c,f.name+(doc.numPages>1?` (${i}쪽)`:''));}
        if(doc.numPages>5)toast(`${f.name}은 앞 5쪽만 넣었어요`);
      } else if(ext==='docx'){const mm=await loadLib('docx');const r=await (mm.default||mm).extractRawText({arrayBuffer:await f.arrayBuffer()});await ingestText(r.value,f.name);}
      else if(ext==='xlsx'||ext==='xls'){const XL=await loadLib('xlsx');const wb=XL.read(await f.arrayBuffer(),{type:'array'});const txt=wb.SheetNames.slice(0,3).map(n=>'['+n+']\n'+XL.utils.sheet_to_csv(wb.Sheets[n])).join('\n');await ingestText(txt,f.name);}
      else if(['txt','md','csv'].includes(ext)){await ingestText(await f.text(),f.name);}
      else toast(`${f.name}은 아직 못 읽는 형식이에요. 사진으로 찍거나 PDF로 저장해서 올려주세요`);
    }catch(_){toast(`${f.name}을 열지 못했어요. 사진으로 찍어서 올려주세요`);}
  }
  if(!forPost){render();runQueue();}
  return ids;
}
function addDocPage(canvas,name){
  const thumb=(()=>{const c=document.createElement('canvas');const r=Math.min(1,900/Math.max(canvas.width,canvas.height));c.width=canvas.width*r;c.height=canvas.height*r;c.getContext('2d').drawImage(canvas,0,0,c.width,c.height);return c.toDataURL('image/jpeg',0.75);})();
  const m={id:uid(),src:'doc',fileName:name,kind:null,menu:[],summary:'',tags:[],facts:[],hash:null,quality:0.6,group:null,rep:true,pinned:false,excluded:false,used:0,lastUsed:0,at:Date.now(),archived:false,ends:null,faces:false,status:'pending',thumb};
  M[m.id]=m;saveMat(m);
}
async function ingestText(text,fileName){
  const t=text.trim(); if(!t)return;
  const m={id:uid(),src:'text',fileName:fileName||'',kind:'글',menu:[],summary:(fileName?fileName+' · ':'')+t.slice(0,50),text:t.slice(0,3000),tags:[],facts:[],hash:null,quality:0.7,group:null,rep:true,pinned:false,excluded:false,used:0,lastUsed:0,at:Date.now(),archived:false,ends:null,faces:false,status:'pending',thumb:null};
  M[m.id]=m; saveMat(m); render(); runQueue();
}
/* 정리 대기열: 대표 자료만 AI(가벼운 모델)로 한 번 정리 */
async function runQueue(){
  if(queueRunning)return; queueRunning=true;
  try{
    for(;;){
      const m=Object.values(M).find(x=>x.status==='pending'&&x.rep&&!x.analysisOwner);
      if(!m)break;
      if(!cap.sample){ // AI 없이: 사장님이 직접 종류를 고르게
        if(!UI.sampleKnown)break;
        Object.values(M).filter(x=>x.status==='pending'&&!x.analysisOwner).forEach(x=>{x.status='manual';x.kind=x.kind||(x.src==='text'?'글':'메뉴');x.summary=x.summary||'정리 전 자료 · 종류를 골라주세요';saveMat(x);});
        break;
      }
      try{
        const r=await aiTag(m);
        Object.assign(m,{kind:KINDS.includes(r.kind)?r.kind:(m.src==='text'?'글':'메뉴'),menu:(r.menu||[]).filter(n=>S.profile.menu.some(x=>x.name===n)),summary:String(r.summary||'').slice(0,80),tags:(r.tags||[]).slice(0,6).map(String),faces:!!r.faces,storePhoto:m.src==='photo'?r.storePhoto!==false:false,topicIdea:String(r.topicIdea||'').slice(0,30),questions:(r.questions||[]).slice(0,2).map(String),status:'ready'});
        if(m.faces){m.excluded=true;}
        // 묶음 형제에게 같은 정리 결과 복사
        if(m.group)Object.values(M).filter(x=>x.group===m.group&&x.id!==m.id).forEach(x=>{Object.assign(x,{kind:m.kind,menu:m.menu,summary:m.summary,tags:m.tags,faces:m.faces,status:'ready'});saveMat(x);});
        handleFacts(m,r.facts||[]);
        saveMat(m);
        if(UI.flow&&UI.flow.stage==='input'&&UI.flow.photoMat===m.id&&!UI.flow.topic.trim()&&m.storePhoto!==false&&(m.topicIdea||m.menu[0])){UI.flow.topic=m.topicIdea||(m.menu[0]+' 소개');UI.flow.topicAuto=true;}
      }catch(e){
        m.status='error'; saveMat(m);
        if(e&&e.code==='rate_limited'){toast('정리 요청이 많아요. 잠시 후 이어서 할게요');break;}
      }
      render();
    }
  }finally{queueRunning=false;render();}
}
function handleFacts(m,facts){
  const menu=S.profile.menu;
  facts.forEach(f=>{
    if(f&&f.type==='price'&&f.item&&Number(f.value)>0){
      const v=Number(f.value), cur=menu.find(x=>x.name===f.item);
      if(cur&&cur.price!==v) addInbox({type:'priceChange',item:f.item,from:cur.price,to:v,mat:m.id});
      else if(!cur) addInbox({type:'menuNew',item:String(f.item),to:v,mat:m.id});
    }
    if(f&&f.type==='event'&&f.title){ addInbox({type:'event',title:String(f.title),ends:f.ends||'',mat:m.id}); m.kind='이벤트'; }
  });
  if(m.faces) addInbox({type:'face',mat:m.id});
}
function addInbox(it){ if(S.inbox.some(x=>x.type===it.type&&x.item===it.item&&x.to===it.to&&x.mat===it.mat))return; S.inbox.push(Object.assign({id:uid()},it)); persist(); }

/* 자동 보관·만료 (앱 열 때 한 번) */
function housekeeping(){
  const now=Date.now();let moved=0,expired=0;
  Object.values(M).forEach(m=>{
    if(m.ends&&!m.archived&&new Date(m.ends+'T23:59:59').getTime()<now){m.archived=true;expired++;saveMat(m);return;}
    const last=Math.max(m.lastUsed||0,m.at||0);
    if(!m.archived&&!m.pinned&&!m.example&&now-last>ARCHIVE_DAYS*DAY){m.archived=true;moved++;saveMat(m);}
  });
  if(expired)toast(`끝난 이벤트 자료 ${expired}개를 보관함으로 옮겼어요`);
  else if(moved)toast(`3개월 넘게 안 쓴 자료 ${moved}개를 보관함으로 옮겼어요`);
}

/* =========================================================
   자료 고르기: ① 걸러내기 ② 점수 ③ (많으면) 가벼운 AI 선택
   ========================================================= */
function usable(m){return m.status!=='pending'&&m.status!=='error'&&m.rep&&!m.excluded&&!m.archived;}
function words(t){return String(t||'').replace(/[^\p{L}\p{N}\s]/gu,' ').split(/\s+/).map(w=>w.replace(/(은|는|이|가|을|를|의|에|로|으로|와|과|도|만|요)$/,'')).filter(w=>w.length>=2);}
function scoreMat(m,topic,wantKind){
  const tw=new Set(words(topic));
  const menuHit=m.menu.some(n=>topic.includes(n)||words(n).some(w=>tw.has(w)))?1:0;
  const kw=words(m.summary+' '+m.tags.join(' ')+' '+m.menu.join(' ')).filter(w=>tw.has(w)).length;
  const kindHit=wantKind&&m.kind===wantKind?1:0;
  const recent=(Date.now()-(m.lastUsed||0))<14*DAY?(m.used||0):0;
  return 3*menuHit+2*Math.min(kw,3)+1.5*kindHit+1*(m.quality||0.5)+(m.pinned?3:0)-0.8*recent;
}
function relevance(m,topic,wantKind){const tw=new Set(words(topic));const menuHit=m.menu.some(n=>topic.includes(n)||words(n).some(w=>tw.has(w)));const kw=words(m.summary+' '+m.tags.join(' ')+' '+m.menu.join(' ')).some(w=>tw.has(w));return (menuHit||kw?2:0)+(wantKind&&m.kind===wantKind?1:0);}
async function selectMaterials(topic,wantKind){
  const cands=Object.values(M).filter(usable).filter(m=>relevance(m,topic,wantKind)>0).map(m=>({m,s:scoreMat(m,topic,wantKind)})).sort((a,b)=>b.s-a.s).slice(0,15);
  let ids=cands.slice(0,5).map(x=>x.m.id);
  if(cands.length>8&&cap.sample){
    try{
      const list=cands.map(x=>`${x.m.id}: [${x.m.kind}] ${x.m.summary}`).join('\n');
      const r=await cap.sample.json(`주제 "${topic}"로 가게 홍보 글을 쓴다. 아래 자료 중 가장 잘 맞는 것을 3~5개 고르고, 사진이 있으면 1개 이상 포함하라.\n${list}\nJSON만: {"ids":["..."]}`,{modelTier:'quick',task:'selection'});
      const ok=(r.ids||[]).filter(id=>M[id]); if(ok.length)ids=ok.slice(0,5);
    }catch(_){}
  }
  return ids;
}
function mainPhoto(ids){const ps=ids.map(i=>M[i]).filter(m=>m&&m.thumb&&m.src==='photo'&&!m.excluded&&!m.archived&&m.storePhoto!==false);ps.sort((a,b)=>(b.pinned-a.pinned)||(b.quality-a.quality));return ps[0]||null;}
function unusedGood(){return Object.values(M).filter(m=>usable(m)&&m.thumb&&m.src==='photo'&&!m.used&&m.quality>=0.4);}

/* =========================================================
   검사 (막는 것 / 경고) + 손님 반응 체크
   ========================================================= */
function priceSet(){return new Set(S.profile.menu.map(m=>Number(m.price)).filter(Boolean));}
function checkDraft(chId,d,ctx){
  const issues=[];const text=(d.title||'')+'\n'+(d.body||'');
  const ps=priceSet();const re=/(\d{1,3}(?:,\d{3})+|\d{3,7})\s*원/g;let m;const seen=new Set();
  while((m=re.exec(text))){const n=Number(m[1].replace(/,/g,''));if(!ps.has(n)&&!seen.has(n)){seen.add(n);issues.push({sev:'block',kind:'fact',msg:`‘${m[0]}’은 매장 정보에 없는 가격이에요`,fix:'매장 정보의 가격으로 고치거나 빼야 해요'});}}
  const hrs=(S.profile.hours||'').replace(/\s/g,'');const tr=/(\d{1,2}):(\d{2})/g;
  while((m=tr.exec(text))){const a=String(Number(m[1]))+':'+m[2],b=m[1].padStart(2,'0')+':'+m[2];if(!hrs.includes(a)&&!hrs.includes(b))issues.push({sev:'block',kind:'fact',msg:`‘${m[0]}’은 영업시간에 없는 시각이에요`,fix:'영업시간을 확인해 주세요'});}
  (S.profile.banned||[]).forEach(w=>{const k=String(w).replace(/[‘’'"]/g,'').trim();if(k&&text.includes(k))issues.push({sev:'block',kind:'banned',msg:`쓰지 않기로 한 ‘${k}’이 들어 있어요`,fix:'표현을 바꿔야 해요'});});
  const cl=CLICHES.filter(c=>text.includes(c));if(cl.length)issues.push({sev:'warn',kind:'cliche',msg:`AI 티 나는 표현: ${cl.map(c=>'‘'+c+'’').join(', ')}`,fix:'우리 가게만의 구체적인 말로 바꾸면 좋아요'});
  if(CHMAP[chId].photo&&!ctx.photo)issues.push({sev:'block',kind:'photo',msg:'사진이 없어요',fix:'직접 찍은 사진이 있어야 올릴 수 있어요'});
  const day=dayKey(ctx.when||Date.now());const cnt=S.posts.filter(p=>p.channels.includes(chId)&&dayKey(p.when)===day).length;
  if(cnt>=CHMAP[chId].perDay)issues.push({sev:'block',kind:'pace',msg:`${CHMAP[chId].name}은 하루 ${CHMAP[chId].perDay}개까지예요`,fix:'몰아서 올리면 노출이 떨어질 수 있어 날짜를 바꿔야 해요'});
  return issues;
}
function sentences(t){return String(t||'').split(/[.!?\n]+/).map(s=>s.replace(/\s+/g,' ').trim()).filter(s=>s.length>=18);}

/* ---- 내용 문제(가격·시간·금지어): 위치까지 찾아서 바로 고칠 수 있게 ---- */
function nearestMenu(text,idx){let best=null,bd=1e9;S.profile.menu.forEach(m=>{const p=text.lastIndexOf(m.name,idx);if(p>=0&&idx-p<40&&idx-p<bd){bd=idx-p;best=m;}});return best;}
function contentProblems(d){
  const out=[],ps=priceSet(),own=UI.flow?[(UI.flow.note||''),(UI.flow.whyDetail||'')].concat(Object.values(UI.flow.answers||{})).join(' '):'';(own.match(/(\d{1,3}(?:,\d{3})+|\d{3,7})\s*원/g)||[]).forEach(x=>ps.add(Number(x.replace(/[^\d]/g,''))));const hrs=((S.profile.hours||'')+own).replace(/\s/g,'');
  ['title','body'].forEach(field=>{const text=d[field]||'';let m;
    const re=/(\d{1,3}(?:,\d{3})+|\d{3,7})\s*원/g;
    while((m=re.exec(text))){const n=Number(m[1].replace(/,/g,''));if(!ps.has(n)){const nm=nearestMenu(text,m.index);out.push({kind:'price',field,token:m[0],suggest:nm?won(nm.price):null,menu:nm?nm.name:null});}}
    const tr=/(\d{1,2}):(\d{2})/g;
    while((m=tr.exec(text))){const a=String(Number(m[1]))+':'+m[2],b=m[1].padStart(2,'0')+':'+m[2];if(!hrs.includes(a)&&!hrs.includes(b))out.push({kind:'time',field,token:m[0]});}
    (S.profile.banned||[]).forEach(w=>{const k=String(w).replace(/[‘’'"]/g,'').trim();if(k&&text.includes(k))out.push({kind:'banned',field,token:k});});
  });
  return out;
}
function dropSentence(text,token){const parts=String(text).split(/(?<=[.!?。\n])/);return parts.filter(p=>!p.includes(token)).join('').replace(/\n{3,}/g,'\n\n').trim();}
function applyFix(d,pb,how){
  if(how==='replace'&&pb.suggest){d[pb.field]=d[pb.field].replace(pb.token,pb.suggest);return;}
  if(pb.kind==='banned'){d[pb.field]=d[pb.field].split(pb.token).join('').replace(/ {2,}/g,' ');return;}
  d[pb.field]=dropSentence(d[pb.field],pb.token);
}
function styleProblems(f,c){const d=f.drafts[c];const text=(d.title||'')+'\n'+(d.body||'');const out=CLICHES.filter(x=>text.includes(x)).map(x=>({kind:'cliche',token:x}));const others=f.selected.filter(x=>x!==c&&f.drafts[x]).map(x=>sentences(f.drafts[x].body)).flat();sentences(d.body).forEach(sn=>{if(others.includes(sn))out.push({kind:'dup',token:sn.slice(0,20)});});return out;}
function paceBlocked(){return false;}
/* 생성 직후 자동으로 고치기: 사장님이 숨은그림 찾기를 하지 않게 */
async function autoFixAll(f,allowRewrite=true){
  let fixedFact=0,fixedBan=0,fixedStyle=0;
  for(const c of DRAFT_CH){
    if(!f.drafts[c])continue;
    const d=f.drafts[c];const probs=contentProblems(d),style=styleProblems(f,c);
    if(!probs.length&&!style.length)continue;
    f.genMsg=`${CHMAP[c].name} 글을 매장 정보와 맞추는 중`;render();
    if(allowRewrite&&cap.sample&&!f.fellBack){
      try{const r=await aiRewrite(c,d,'아래 문제만 고치고 나머지 문장은 최대한 그대로 둔다.',probs.map(p=>({msg:p.kind==='price'?`‘${p.token}’은 매장 정보에 없는 가격 → 매장 정보 값으로 바꾸거나 빼기`:p.kind==='time'?`‘${p.token}’은 영업시간에 없는 시각 → 빼기`:`‘${p.token}’은 금지 표현 → 다른 말로`})).concat(style.map(x=>({msg:x.kind==='cliche'?`상투 표현 ‘${x.token}’ → 구체적인 말로`:`다른 채널과 같은 문장 “${x.token}…” → 다르게`}))),f.mats);
        if(r&&r.body){d.body=r.body;if(r.title!=null&&CHMAP[c].title)d.title=r.title;fixedStyle+=style.length;}}catch(_){}
    }
    const left=contentProblems(d);left.forEach(pb=>applyFix(d,pb,'replace'));
    probs.forEach(p=>{if(p.kind==='banned')fixedBan++;else fixedFact++;});
  }
  const dropped=[];f.selected.slice().forEach(c=>{if(paceBlocked(c,f.when)){f.selected=f.selected.filter(x=>x!==c);dropped.push(c);}});
  f.paceDropped=dropped;
  const parts=[];if(fixedFact)parts.push(`매장 정보와 다른 가격·시간 ${fixedFact}곳`);if(fixedBan)parts.push(`쓰지 않기로 한 표현 ${fixedBan}곳`);if(fixedStyle)parts.push(`AI 티 나는 표현·중복 문장 ${fixedStyle}곳`);
  f.autoNote=parts.length?parts.join(', ')+'을 자동으로 고쳤어요.':'';
  f.caught=fixedFact+fixedBan;
}
/* 사장님이 해야 할 일만: 무엇을, 어디서, 버튼 하나로 */
function todos(f){
  const list=[];
  const photoCh=f.selected.filter(c=>CHMAP[c].photo);
  if(!f.photo&&photoCh.length){const names=photoCh.map(c=>CHMAP[c].name).join('·');list.push({id:'photo',text:`${names}${eunNeun(names.split('·').pop())} 사진이 있어야 올라가요.`,acts:[['openPicker','자료함에서 사진 고르기','primary'],['uploadForPost','지금 찍어 올리기',''],['dropPhotoCh','사진 없이 되는 채널만 올리기','ghost']]});}
  DRAFT_CH.forEach(c=>{if(!f.selected.includes(c)||!f.drafts[c])return;contentProblems(f.drafts[c]).forEach((pb,i)=>{
    const where=`${CHMAP[c].name} ${pb.field==='title'?'제목':'본문'}`;
    const what=pb.kind==='price'?`‘${pb.token}’은 매장 정보에 없는 가격이에요.`:pb.kind==='time'?`‘${pb.token}’은 영업시간과 달라요.`:`‘${pb.token}’은 쓰지 않기로 한 표현이에요.`;
    const acts=[];if(pb.kind==='price'&&pb.suggest)acts.push(['fixReplace',`${pb.suggest}로 바꾸기`,'primary']);acts.push(['fixDrop',pb.kind==='banned'?'그 말 빼기':'그 문장 빼기',pb.kind==='price'&&pb.suggest?'':'primary']);if(pb.kind!=='banned')acts.push(['nav:store','매장 정보가 틀렸어요','ghost']);
    list.push({id:c+'|'+i,ch:c,pb,text:`${where}: ${what}`,acts});});});
  return list;
}

function allIssues(f){
  const sel=f.selected.filter(c=>c!=='place'&&f.drafts[c]);const map={};
  sel.forEach(c=>sentences(f.drafts[c].body).forEach(s=>{(map[s]=map[s]||new Set()).add(c);}));
  const res={};sel.forEach(c=>{res[c]=checkDraft(c,f.drafts[c],{photo:!!f.photo,when:f.when});});
  Object.entries(map).forEach(([s,set])=>{if(set.size>1)set.forEach(c=>{if(!res[c].some(i=>i.kind==='dup'))res[c].push({sev:'warn',kind:'dup',msg:`다른 채널과 같은 문장이 있어요: “${s.slice(0,24)}…”`,fix:'채널마다 다르게 쓰면 중복 글로 보이지 않아요'});});});
  return res;
}
// 손님 반응 체크 (막지 않음, 글 품질 지표)
function appeal(chId,d,f){
  const text=(d.title||'')+' '+(d.body||'');const first=(d.body||'').split('\n').find(l=>l.trim())||'';
  const detailWords=new Set();f.mats.forEach(id=>{const m=M[id];if(m)words(m.summary+' '+m.tags.join(' ')).forEach(w=>detailWords.add(w));});S.stories.forEach(s=>words(s.a).forEach(w=>detailWords.add(w)));S.profile.strengths.forEach(s=>words(s).forEach(w=>detailWords.add(w)));
  const hits=words(text).filter(w=>detailWords.has(w)&&w.length>=2);const uniq=new Set(hits);
  const len=(d.body||'').replace(/\s/g,'').length;const L=CHMAP[chId].len||[0,9999];
  const items=[
    {ok:uniq.size>=3,label:'우리 가게만의 디테일',hint:uniq.size>=3?[...uniq].slice(0,3).join(', '):'가게 이야기·자료에서 구체적인 내용을 더 넣어보세요'},
    {ok:chId==='shorts'||CTA_WORDS.some(w=>text.includes(w)),label:'와야 할 이유·행동 유도',hint:'“들러주세요”, “예약”, “포장” 같은 다음 행동'},
    {ok:first.trim().length>0&&first.trim().length<=40,label:'첫 줄이 짧고 눈에 띔',hint:'첫 줄은 40자 이내가 좋아요'},
    {ok:len>=L[0]&&len<=L[1],label:'채널에 맞는 길이',hint:`${L[0]}~${L[1]}자 권장 · 지금 ${len}자`},
    {ok:!CHMAP[chId].photo||!!f.photo,label:'실제 사진',hint:'직접 찍은 사진'}
  ];
  return {items,score:items.filter(i=>i.ok).length};
}

/* =========================================================
   공통 AI 호출 (Claude / ChatGPT)
   ========================================================= */
function profileText(){
  if(guestMode)return '가게 정보는 제공되지 않았다. 이름·동네·영업시간·가격·등록 메뉴·차별점을 추측하지 않는다. 이번에 올린 사진과 직접 입력한 설명만 사용한다.';
  const p=S.profile,T=IND[p.industry],f=p.fields||{};
  const req=T.req.map(r=>{const v=f[r.k];const t=Array.isArray(v)?v.join(', '):v;return t?`${r.label}: ${t}`:'';}).filter(Boolean);
  const ex=(T.extra||[]).map(([k,l])=>p.extra&&p.extra[k]?`${l}: ${p.extra[k]}`:'').filter(Boolean);
  const sns=SNS_FIELDS.map(x=>{const v=p.sns&&p.sns[x.k];return v&&String(v).trim()?`${x.label}: ${String(v).trim()}`:'';}).filter(Boolean);
  return [`업종: ${T.label}`,`가게 이름: ${p.name||'(미입력)'}`,`동네: ${p.area||'(미입력)'}`,`영업시간: ${p.hours||'(미입력 — 시간 언급 금지)'}`].concat(req).concat([
    `${T.item}과 가격(이 값만 사용): ${p.menu.length?p.menu.map(m=>m.name+' '+won(m.price)).join(', '):'(없음 — 가격 언급 금지)'}`,
    `차별점: ${p.strengths.join(' / ')||'(없음)'}`]).concat(ex).concat(sns.length?[`SNS: ${sns.join(' · ')}`]:[]).concat([
    `말투: ${{warm:'다정한 존댓말',clean:'깔끔하고 단정한 존댓말',fun:'유쾌하고 가벼운 존댓말'}[p.tone]}`,`쓰지 말 것: ${p.banned.join(', ')}`]).join('\n');
}
function matsText(ids){return ids.map(id=>M[id]).filter(Boolean).map(m=>`- [${m.kind}] ${m.summary}${m.tags.length?' ('+m.tags.join(', ')+')':''}${m.text?' 원문: '+m.text.slice(0,300):''}`).join('\n')||'(없음)';}
function seasonHint(){const mo=new Date().getMonth()+1;if(S.profile.industry==='academy')return({1:'겨울방학 특강',2:'신학기 준비',3:'신학기 적응',4:'중간고사 대비',5:'중간고사 이후',6:'기말고사 대비',7:'여름방학 특강',8:'2학기 준비',9:'2학기 적응',10:'중간고사 대비',11:'수능·기말, 겨울방학 특강 모집',12:'겨울방학 특강'})[mo];if(S.profile.industry==='hospital')return({1:'환절기 호흡기·면역 관리',2:'환절기 알레르기·피부 관리',3:'봄철 알레르기·미세먼지',4:'봄철 관절·야외활동 부상',5:'가정의 달 건강검진',6:'초여름 냉방병·식중독 주의',7:'여름철 피부·탈수 관리',8:'휴가철 응급·여행 전 상담',9:'환절기 감기·독감 대비',10:'가을 환절기 호흡기 관리',11:'독감·폐렴 예방접종 시즌',12:'연말 건강검진·예방접종'})[mo];return({1:'새해',2:'졸업·발렌타인',3:'봄 시작',4:'봄나들이',5:'가정의 달',6:'초여름',7:'한여름',8:'휴가철',9:'초가을',10:'가을',11:'초겨울',12:'연말 모임'})[mo];}
async function askJson(prompt,opts){
  if(!cap.sample)throw{code:'no_sample'};
  try{return await cap.sample.json(prompt,Object.assign({modelTier:'default'},opts||{}));}
  catch(e){if(e?.name==='AbortError')throw e;UI.aiError=e&&e.message||'AI에 연결하지 못했어요.';if(e&&['not_granted','not_configured'].includes(e.code)){cap.sample=null;UI.sampleOff=true;}render();throw e;}
}
async function aiTag(m){
  const menuNames=S.profile.menu.map(x=>x.name).join(', ')||'(없음)';
  let base=`${guestMode?'홍보용 사진·문서':`동네 ${IND[S.profile.industry].label}의 마케팅 자료`}를 정리한다. 등록된 메뉴: ${menuNames}.
JSON만 출력: {"storePhoto":가게·메뉴·공간·사람·만드는 과정을 직접 찍은 사진이면 true, 화면 캡처·표·문서·광고물·관련 없는 이미지면 false,"topicIdea":"이 자료로 손님에게 알릴 만한 홍보 주제 20자 이내(가게와 관련 없으면 빈 값)","questions":["이 자료로 글을 쓸 때 사장님만 아는 구체적 사실을 끌어낼 짧은 질문 2개(예: 언제부터 팔았나요? 재료는 어디서?)"],"kind":"메뉴|공간|사람|과정|이벤트|후기|글 중 하나","menu":["등록된 메뉴 이름 중 보이는 것"],"summary":"40자 이내 사실 묘사","tags":["2~6개"],"faces":사람 얼굴이 알아볼 수 있게 보이면 true,"facts":[{"type":"price","item":"메뉴 이름","value":숫자} 또는 {"type":"event","title":"","ends":"YYYY-MM-DD 또는 빈 값"}]}
보이지 않는 것은 쓰지 않는다. 가격·이벤트는 글자로 분명히 보일 때만 facts에 넣는다.`;
  if(m.src==='text') return await askJson(base+'\n자료(사장님이 올린 글·파일 내용):\n'+m.text,{modelTier:'quick',task:'tags'});
  if(m.src==='doc') base+='\n이 이미지는 사진이 아니라 문서(전단지·메뉴판·가격표·안내문 등) 페이지다. 적힌 글자에서 사실을 뽑는다.';
  const opts={modelTier:'quick',task:'tags',images:[await photoBlob(m.thumb)]};
  return await askJson(base,opts);
}
const RULES=`${OWNER_PROMOTION_VOICE}
규칙:
- 가격·시간·메뉴 이름은 매장 정보에 있는 값만 그대로 쓴다. 없으면 언급하지 않는다. 숫자를 지어내지 않는다.
- 아래 '이번 글 자료'와 가게 이야기에서 구체적인 디테일을 2개 이상 넣는다. 자료에 없는 장면은 지어내지 않는다.
- 첫 줄은 40자 이내로, 손님이 멈춰서 볼 구체적인 문장으로 시작한다.
- 쇼츠를 뺀 모든 채널은 마지막에 와야 할 이유나 다음 행동(방문·예약·포장·상담 등)을 한 문장 넣는다.
- 상투 표현 금지: ${CLICHES.join(', ')}.
- 쓰지 말 것 목록의 표현은 절대 쓰지 않는다. 채널끼리 같은 문장을 쓰지 않는다.
- 학원이면 성적·합격 보장, 다른 학원 비교, 학생 실명·점수를 쓰지 않는다.
- 미용이면 치료·완치·부작용 없음 같은 의료·효과 보장 표현을 쓰지 않는다.
- 이모지 없이 한국어로 쓴다.`;
async function aiTopics(){
  const pool=Object.values(M).filter(usable).sort((a,b)=>(a.used-b.used)||(b.quality-a.quality)).slice(0,20);
  const recent=S.posts.slice(-6).map(p=>p.topic).join(', ')||'(없음)';const d=new Date();
  const prompt=`당신은 동네 가게 사장님의 마케팅 비서다. 오늘 올릴 주제 3개를 제안하라.
오늘: ${today()} (${WD[d.getDay()]}요일), 시즌: ${seasonHint()}
최근 올린 주제: ${recent}
매장 정보:
${profileText()}
가게 이야기: ${S.stories.map(s=>s.a).join(' / ')||'(없음)'}
쓸 수 있는 자료(아직 덜 쓴 순서):
${pool.map(m=>`${m.id}: [${m.kind}] ${m.summary} (사용 ${m.used}회)`).join('\n')||'(없음)'}
규칙: 서로 다른 종류로 고르고 최근 주제와 겹치지 않게. 가능하면 아직 안 쓴 자료를 살린다. 매장 정보·자료에 없는 사실은 근거로 쓰지 않는다.
JSON만: {"topics":[{"title":"20자 이내","why":"오늘인 이유 한 문장","tag":"2~4자","kind":"메뉴|공간|사람|과정|이벤트|후기","matIds":["위 자료 id 1~3개"],"basis":[{"k":"근거 종류","v":"짧은 근거"}]}]}`;
  const r=await askJson(prompt,{modelTier:'quick',task:'topics'});
  if(!r||!Array.isArray(r.topics))throw{code:'bad'};
  return r.topics.slice(0,3).map(t=>Object.assign(t,{matIds:(t.matIds||[]).filter(id=>M[id])}));
}
async function aiDrafts(f,signal){
  const prompt=`당신은 동네 가게의 마케팅 글을 쓰는 작가다. 주제에 맞춰 채널별 글을 써라.
주제: ${f.topic}
사장님 한 줄: ${f.note||'(없음)'}
누구에게: ${(f.aud||[]).join(', ')||'(지정 없음)'} — 이 손님들이 궁금해할 것을 먼저 쓴다
왜 지금 와야 하나: ${(f.why||[]).join(', ')||'(지정 없음)'}${f.whyDetail?' — '+f.whyDetail:''} — 마지막 행동 유도 문장에 반영한다. 사장님이 적지 않은 할인·기간은 지어내지 않는다
이 사진에 대한 사장님 답변(가장 중요한 디테일, 반드시 반영): ${(f.qa||[]).map(x=>'Q '+x.q+' A '+x.a).join(' | ')||'(없음)'}
오늘: ${today()}, 시즌: ${seasonHint()}
매장 정보:
${profileText()}
가게 이야기(사장님 답변): ${S.stories.map(s=>'Q '+s.q+' A '+s.a).join(' | ')||'(없음)'}
이번 글 자료:
${matsText(f.mats)}
${f.photo?'첨부 사진은 이번 글의 대표 사진이다. 사진에 보이는 것만 묘사한다.':'대표 사진 없음.'}
${RULES}
채널 형식:
- blog: title 40자 이내(동네+업종 키워드), body 600~900자, 문단 4~6개, 마지막 문단에 위치·영업시간(매장 정보에 있을 때만)
- insta: body 250자 이내, 마지막 줄 해시태그 4~6개
- shorts: title 40자 이내, body는 15초 영상 가운데 세 장면의 자막 3줄(각 18자 이내, 줄바꿈). 도입(주제)과 마지막 방문 안내는 앱에서 별도로 넣는다.
- threads: body 180자 이내, 말하듯
- facebook: body 300자 이내
- daangn: title 30자 이내, body 300자 이내, 이웃에게 말하듯
JSON만: {"blog":{"title":"","body":""},"insta":{"body":""},"shorts":{"title":"","body":""},"threads":{"body":""},"facebook":{"body":""},"daangn":{"title":"","body":""}}`;
  const opts={modelTier:'default',task:'drafts',signal};
  if(f.photo)opts.images=[await photoBlob(f.photo)];
  return await askJson(prompt,opts);
}
async function aiRewrite(chId,d,instruction,issues,mats){
  const prompt=`다음 ${CHMAP[chId].name} 글을 고쳐라. 요청: ${instruction}
${issues&&issues.length?'반드시 해결: '+issues.map(i=>i.msg).join(' / '):''}
매장 정보:
${profileText()}
이번 글 자료:
${matsText(mats||[])}
가게 이야기: ${S.stories.map(s=>s.a).join(' / ')||'(없음)'}
${RULES}
원래 글:
${CHMAP[chId].title?'제목: '+(d.title||'')+'\n':''}본문: ${d.body}
JSON만: {${CHMAP[chId].title?'"title":"",':''}"body":""}`;
  return await askJson(prompt,{modelTier:'default',task:'rewrite'});
}
function fallbackDrafts(f){
  const p=S.profile,st=p.strengths[0]||'',story=(S.stories[0]&&S.stories[0].a)||'',mt=f.mats.map(id=>M[id]).filter(Boolean)[0],m=p.menu[0];
  const spec=IND[p.industry]||{label:'가게'};
  const price=m?`${m.name} ${won(m.price)}`:'';const hrs=p.hours?`영업시간은 ${p.hours}예요.`:'';const det=mt?mt.summary:st;
  return {blog:{title:`${p.area} ${spec.label} ${p.name} | ${f.topic}`.trim(),body:`${det}\n\n${p.name}에서 ${f.topic} 소식을 전해요. ${f.note||''}\n\n${story}\n\n${st?'저희는 '+st+'을(를) 자랑으로 해요. ':''}${price?'대표 메뉴는 '+price+'이에요.':''}\n\n${hrs} 편하게 들러주세요.`},
    insta:{body:`${det}\n${f.note||st}\n편하게 들러주세요.\n\n#${(p.area||'').replace(/\s/g,'')} #${(p.name||'').replace(/\s/g,'')} #${spec.label}`},
    shorts:{title:`${f.topic} | ${p.name}`,body:`${det.slice(0,18)}\n${st.slice(0,18)}\n${(price||p.name).slice(0,18)}`},
    threads:{body:`${f.topic} 이야기예요. ${story.slice(0,90)} 들러주세요.`},
    facebook:{body:`${p.name} 소식: ${f.topic}. ${det}. ${hrs}`},
    daangn:{title:`[${p.name}] ${f.topic}`.slice(0,30),body:`이웃분들 안녕하세요. ${det}. ${f.note||st} ${hrs} 들러주세요.`}};
}

/* =========================================================
   아이콘 · 공용 조각
   ========================================================= */
const I={home:'<path d="M4 11l8-6 8 6v9H4z"/>',plus:'<path d="M12 5v14M5 12h14"/>',store:'<path d="M4 9l1.5-4h13L20 9M4 9v11h16V9M4 9h16M10 20v-5h4v5"/>',chart:'<path d="M5 20V10M12 20V4M19 20v-7"/>',box:'<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',cam:'<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',check:'<path d="M5 12l5 5 9-10"/>',back:'<path d="M15 6l-6 6 6 6"/>',copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',trash:'<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',edit:'<path d="M4 20h4L19 9l-4-4L4 16z"/>',spark:'<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',pin:'<path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7"/>',ban:'<circle cx="12" cy="12" r="8"/><path d="M6.5 6.5l11 11"/>',text:'<path d="M5 6h14M5 11h14M5 16h9"/>',x:'<path d="M6 6l12 12M18 6L6 18"/>',user:'<circle cx="12" cy="8" r="3.5"/><path d="M5 19c1.5-3.5 4-5 7-5s5.5 1.5 7 5"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>'};
const ic=(n,s=20)=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`;
const chMark=(c,s=30)=>`<span style="width:${s}px;height:${s}px;border-radius:9px;background:${c.color};color:#fff;font-size:${Math.round(s*.42)}px;font-weight:800;display:inline-grid;place-items:center;flex:none">${c.mark}</span>`;
function matPhoto(m){return (m&&(m.thumb||(UI.libPreview&&UI.libPreview[m.id])))||'';}
const matThumb=(m,cls='')=>matPhoto(m)?`<img src="${matPhoto(m)}" alt="${esc(m.summary)}" class="${cls}">`:`<span class="ph">${ic(m&&m.src==='text'?'text':'cam',20)}</span>`;

/* =========================================================
   네비
   ========================================================= */
const NAV=[{id:'home',label:'오늘',icon:'home'},{id:'create',label:'새 글',icon:'plus'},{id:'status',label:'현황',icon:'chart'},{id:'store',label:'우리 가게',icon:'store'},{id:'library',label:'자료함',icon:'box'}];
const BNAV=['home','status','create','store','library']; // 모바일: 가운데 + 버튼
function renderNav(){
  if(useCreateV2()&&!['landing','login','signup'].includes(UI.view)){
    const waiting=S.posts.filter(p=>Object.values(p.status||{}).some(v=>v.state==='wait'||v.state==='manual')).length||(S.inbox||[]).some(item=>item.type==='face');
    const quota=freeMode&&FREE_QUOTA?`글 세트 ${FREE_QUOTA.used}/${FREE_QUOTA.limit}회`:QUOTA?formatMemberQuota(QUOTA):'';
    const nav=v2AppNav({view:UI.view,statusDot:!!waiting,shop:(S.profile&&S.profile.name)||(AUTH.user&&AUTH.user.name)||'',email:AUTH.user?AUTH.user.email:'',plan:quota,loggedIn:!!AUTH.user&&!guestMode,accountOpen:!!UI.v2Account});
    $('#sideNav').innerHTML=nav.side;
    $('#bottomNav').innerHTML=nav.bottom;
    const guestAuth=document.querySelector('.app-guest-auth');
    if(guestAuth) guestAuth.innerHTML=guestMode?'<a href="/?view=login">로그인</a><a href="/?view=signup">회원가입</a>':'';
    return;
  }
  const pend=Object.values(M).filter(m=>m.status==='pending').length, inbox=S.inbox.length;
  const waiting=S.posts.filter(p=>Object.values(p.status).some(v=>v.state==='wait'||v.state==='manual')).length;
  const badge=id=>id==='home'&&inbox?inbox:id==='library'&&pend?pend:id==='status'&&waiting?waiting:0;
  const item=n=>`<button class="nav-btn" data-act="nav" data-v="${n.id}" ${UI.view===n.id?'aria-current="page"':''}>${ic(n.icon)}${n.label}${badge(n.id)?`<span class="badge">${badge(n.id)}</span>`:''}</button>`;
  const by=id=>NAV.find(n=>n.id===id);
  const authBlock=AUTH.user
    ?`<div class="nav-auth"><div class="acct">${ic('user',18)}<div class="acct-main"><div class="acct-name"><b class="small">${esc(AUTH.user.name||'사장님')}</b><button class="icon-btn" data-act="nav" data-v="account" aria-label="가입 정보 수정" ${UI.view==='account'?'aria-current="page"':''}>${ic('settings',16)}</button></div><span class="xs muted">${esc(AUTH.user.email)}</span></div></div>${AUTH.admin?'<a class="btn sm ghost block" href="/admin">관리자</a>':''}<button class="btn sm ghost block" data-act="logout">로그아웃</button></div>`
    :guestMode
    ?`<div class="nav-auth"><a class="btn sm dark block" href="/?view=login">로그인</a><a class="btn sm ghost block" href="/?view=signup">회원가입</a></div>`
    :`<div class="nav-auth"><button class="btn sm dark block" data-act="nav" data-v="login">${ic('user',14)}로그인</button><button class="btn sm ghost block" data-act="nav" data-v="signup">회원가입</button></div>`;
  const helpBlock=`<div class="nav-help"><span class="nav-label">도움말</span><a class="nav-btn" href="/guide">사용법 보기</a><a class="nav-btn" href="/guide/accounts">채널 만들기 안내</a>${KAKAO_CHANNEL_URL?`<a class="nav-btn" href="${esc(KAKAO_CHANNEL_URL)}">카카오톡 상담</a>`:''}</div>`;
  const helpMenu=document.getElementById('appHelpMenu');
  if(helpMenu) helpMenu.innerHTML=`<a href="/guide">사용법 보기</a><a href="/guide/accounts">채널 만들기 안내</a>${KAKAO_CHANNEL_URL?`<a href="${esc(KAKAO_CHANNEL_URL)}">카카오톡 상담</a>`:''}`;
  $('#sideNav').innerHTML=`${guestMode?'':''}<button class="nav-btn new" data-act="nav" data-v="create" ${UI.view==='create'?'aria-current="page"':''}>${ic('plus')}새 글 만들기</button>${guestMode?item(by('library')):`${item(by('home'))}<div class="nav-group">${['status','store','library'].map(id=>item(by(id))).join('')}<a class="nav-btn" href="/billing">${ic('store')}요금제</a></div>`}${helpBlock}${authBlock}`;
  const guestAuth=document.querySelector('.app-guest-auth');
  if(guestAuth) guestAuth.innerHTML=guestMode?'<a href="/?view=login">로그인</a><a href="/?view=signup">회원가입</a>':'';
  const bottomIds=guestMode?['create','library']:BNAV;
  $('#bottomNav').innerHTML=bottomIds.map(id=>NAV.find(n=>n.id===id)).filter(Boolean).map(n=>n.id==='create'
    ?`<button class="fab" data-act="nav" data-v="create" aria-label="새 글 만들기" ${UI.view==='create'?'aria-current="page"':''}>${ic('plus',26)}<span class="nav-create-label">새 글</span></button>`
    :`<button data-act="nav" data-v="${n.id}" ${UI.view===n.id?'aria-current="page"':''}>${ic(n.icon,22)}${n.label}${badge(n.id)?`<span class="badge nb">${badge(n.id)}</span>`:''}</button>`).join('');
}

/* =========================================================
   회원가입 · 로그인 (RDS 우선, 없으면 로컬 폴백)
   ========================================================= */
function loadAccounts(){try{return JSON.parse(localStorage.getItem(AUTH_KEY)||'[]');}catch(_){return[];}}
function saveAccounts(list){try{localStorage.setItem(AUTH_KEY,JSON.stringify(list));}catch(_){}}
function loadSession(){try{const s=JSON.parse(localStorage.getItem(SESSION_KEY)||'null');AUTH.user=s&&s.email?{id:s.id,email:s.email,name:s.name||''}:null;}catch(_){AUTH.user=null;}}
function saveSession(user){AUTH.user=user;try{if(user)localStorage.setItem(SESSION_KEY,JSON.stringify(user));else localStorage.removeItem(SESSION_KEY);}catch(_){}}
async function hashPass(pw){
  try{
    const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('majungmul:'+pw));
    return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
  }catch(_){return 'plain:'+pw;}
}
function validEmail(e){return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e||'').trim());}
function applyMemberShopName(name, previous){
  const next=String(name||'').trim();
  if(!next||!S.profile) return;
  const shop=String(S.profile.name||'').trim();
  const prev=String(previous||'').trim();
  if(shop && next===prev) return;
  S.profile.name=next;
}
async function afterAuth(shopName){
  UI.authErr='';
  if(USE_RDS){ await loadCloudData(); await loadQuota(); await loadChannelCreds(); }
  if(sessionStorage.getItem('mj_next')==='shorts3') restoreGuestShortsDraft();
  else beginFreshShop();
  if(!shopBelongsToUser()) beginFreshShop();
  if(shopName) applyMemberShopName(shopName,'');
  S.seenLanding=true;
  persist(true);
  if(S.setupDone&&!S.example) UI.view='home';
  else openMemberCreate();
  render(); window.scrollTo(0,0);
}
function viewAuthShell(title,sub,body,footer){
  const dbNote=dbStatusLabel();
  return `${publicHeaderMarkup({current:'home',signedIn:!!AUTH.user,shopAction:'enter'})}<div class="ld" style="min-height:100vh">
    <div class="stack" style="max-width:440px;width:100%;margin:40px auto;padding:0 20px 60px;gap:16px">
      <div class="stack" style="gap:6px"><h1>${title}</h1><p class="muted">${sub}</p></div>
      <div class="card stack">${body}</div>
      ${footer||''}
      ${dbNote?`<p class="xs muted" style="text-align:center">${esc(dbNote)}</p>`:''}
    </div></div>`;
}
function v2PassField(id, label, autocomplete, placeholder){
  return `<label class="mj-v2-field"><span>${label}</span><span class="mj-v2-pass"><input id="${id}" type="password" autocomplete="${autocomplete}" placeholder="${placeholder}"><button type="button" data-act="authEye" data-v="${id}" aria-label="비밀번호 보기">${v2Icon('eye',22)}</button></span></label>`;
}
function viewLogin(){
  const err=UI.authErr?`<div class="banner warn"><span>${esc(UI.authErr)}</span></div>`:'';
  if(useCreateV2()) return `<div class="mj-v2-auth"><div class="mj-v2-authbody"><h1>다시 오셨네요</h1><p class="mj-v2-helptext">가입한 이메일로 들어와 주세요.</p>${err}
    <label class="mj-v2-field"><span>이메일</span><input id="authEmail" class="mj-v2-input" type="email" autocomplete="username" placeholder="예) boss@store.com"></label>
    ${v2PassField('authPass','비밀번호','current-password','비밀번호')}
    <button type="button" class="mj-v2-flow-go" data-act="doLogin">로그인</button>
    <a class="mj-v2-textlink" href="/?mode=guest">가입 없이 무료로 써 보기</a>
    <p class="mj-v2-helptext">아직 계정이 없나요? <button type="button" class="mj-v2-textlink" data-act="nav" data-v="signup">회원가입</button></p></div></div>`;
  return viewAuthShell('로그인','가입한 이메일로 들어와 주세요.',
    `${err}
    <div class="stack" style="gap:6px"><label class="lbl" for="authEmail">이메일</label><input id="authEmail" class="inp" type="email" autocomplete="username" placeholder="예) boss@store.com"></div>
    <div class="stack" style="gap:6px"><label class="lbl" for="authPass">비밀번호</label><input id="authPass" class="inp" type="password" autocomplete="current-password" placeholder="비밀번호"></div>
    <button class="btn primary lg block" data-act="doLogin">로그인</button>`,
    `<p class="small muted" style="text-align:center">아직 계정이 없나요? <button class="btn sm ghost" data-act="nav" data-v="signup">회원가입</button></p>`);
}
function viewSignup(){
  const err=UI.authErr?`<div class="banner warn"><span>${esc(UI.authErr)}</span></div>`:'';
  if(useCreateV2()) return `<div class="mj-v2-auth"><div class="mj-v2-authbody"><h1>가게 계정을 만들어요</h1><p class="mj-v2-helptext">가입하면 글 세트 5회와 쇼츠 2편을 새로 받아요.</p>${err}
    <label class="mj-v2-field"><span>이름</span><input id="authName" class="mj-v2-input" autocomplete="name" placeholder="예) 온기카페 사장님"></label>
    <label class="mj-v2-field"><span>이메일</span><input id="authEmail" class="mj-v2-input" type="email" autocomplete="username" placeholder="예) boss@store.com"></label>
    ${v2PassField('authPass','비밀번호','new-password','8자 이상')}
    <p class="mj-v2-rule" id="authRuleLen">8자 이상</p>
    ${v2PassField('authPass2','비밀번호 확인','new-password','한 번 더')}
    <p class="mj-v2-rule" id="authRuleSame">비밀번호 확인이 같아야 해요</p>
    <label class="mj-v2-helptext"><input id="authTerms" type="checkbox"> <a href="/terms">이용약관</a>과 <a href="/privacy">개인정보 처리방침</a>에 동의해요</label>
    <button type="button" class="mj-v2-flow-go" data-act="doSignup" id="authSignupGo" disabled>가입하고 시작하기</button>
    <p class="mj-v2-helptext">이미 계정이 있나요? <button type="button" class="mj-v2-textlink" data-act="nav" data-v="login">로그인</button></p></div></div>`;
  return viewAuthShell('회원가입','이메일과 비밀번호로 사장님 계정을 만들어요.',
    `${err}
    <div class="stack" style="gap:6px"><label class="lbl" for="authName">이름</label><input id="authName" class="inp" autocomplete="name" required placeholder="예) 온기카페 사장님"></div>
    <div class="stack" style="gap:6px"><label class="lbl" for="authEmail">이메일</label><input id="authEmail" class="inp" type="email" autocomplete="username" placeholder="예) boss@store.com"></div>
    <div class="stack" style="gap:6px"><label class="lbl" for="authPass">비밀번호</label><input id="authPass" class="inp" type="password" autocomplete="new-password" placeholder="8자 이상"></div>
    <div class="stack" style="gap:6px"><label class="lbl" for="authPass2">비밀번호 확인</label><input id="authPass2" class="inp" type="password" autocomplete="new-password" placeholder="한 번 더"></div>
    <button class="btn primary lg block" data-act="doSignup">가입하고 시작하기</button>`,
    `<p class="small muted" style="text-align:center">이미 계정이 있나요? <button class="btn sm ghost" data-act="nav" data-v="login">로그인</button></p>`);
}
function viewAccount(){
  if(!AUTH.user) return viewLogin();
  if(useCreateV2()){
    const err=UI.authErr?`<div class="banner warn"><span>${esc(UI.authErr)}</span></div>`:'';
    return `<div class="mj-v2-auth"><div class="mj-v2-authbody"><h1>가입 정보</h1>${err}
      <label class="mj-v2-field"><span>이름</span><input id="acctName" class="mj-v2-input" autocomplete="name" value="${esc(AUTH.user.name||'')}"></label>
      <label class="mj-v2-field"><span>이메일</span><input id="acctEmail" class="mj-v2-input" type="email" autocomplete="username" value="${esc(AUTH.user.email||'')}"></label>
      <button type="button" class="mj-v2-textlink" data-act="v2PassOpen">${UI.v2PassOpen?'비밀번호 바꾸기 접기':'비밀번호 바꾸기'}</button>
      ${UI.v2PassOpen?`${v2PassField('acctPass','새 비밀번호','new-password','8자 이상')}${v2PassField('acctPass2','새 비밀번호 확인','new-password','한 번 더')}<label class="mj-v2-field"><span>현재 비밀번호</span><input id="acctCur" class="mj-v2-input" type="password" autocomplete="current-password"></label>`:`<input id="acctPass" type="hidden"><input id="acctPass2" type="hidden"><input id="acctCur" type="hidden">`}
      <button type="button" class="mj-v2-flow-go" data-act="saveAccount">저장</button>
      <a class="mj-v2-textlink" href="/data-deletion">계정과 데이터 지우기</a></div></div>`;
  }
  const err=UI.authErr?`<div class="banner warn"><span>${esc(UI.authErr)}</span></div>`:'';
  return `<div class="stack" style="max-width:480px;gap:16px">
    <div class="stack" style="gap:4px"><h1>계정 설정</h1><p class="muted">가입할 때 입력한 이름, 이메일, 비밀번호를 고칠 수 있어요.</p></div>
    <div class="card stack">
      ${err}
      <div class="stack" style="gap:6px"><label class="lbl" for="acctName">이름·호칭 <span class="muted xs">(선택)</span></label><input id="acctName" class="inp" autocomplete="name" value="${esc(AUTH.user.name||'')}" placeholder="예) 온기카페 사장님"></div>
      <div class="stack" style="gap:6px"><label class="lbl" for="acctEmail">이메일</label><input id="acctEmail" class="inp" type="email" autocomplete="username" value="${esc(AUTH.user.email||'')}"></div>
      <div class="stack" style="gap:6px"><label class="lbl" for="acctPass">새 비밀번호 <span class="muted xs">바꾸지 않으면 비워두세요</span></label><input id="acctPass" class="inp" type="password" autocomplete="new-password" placeholder="8자 이상"></div>
      <div class="stack" style="gap:6px"><label class="lbl" for="acctPass2">새 비밀번호 확인</label><input id="acctPass2" class="inp" type="password" autocomplete="new-password" placeholder="한 번 더"></div>
      <div class="stack" style="gap:6px"><label class="lbl" for="acctCur">현재 비밀번호 <span class="muted xs">이메일이나 비밀번호를 바꿀 때</span></label><input id="acctCur" class="inp" type="password" autocomplete="current-password" placeholder="현재 비밀번호"></div>
      <button class="btn primary block" data-act="saveAccount">저장</button>
    </div>
  </div>`;
}

/* =========================================================
   화면: 오늘
   ========================================================= */
function curTopics(){
  if(S.topics&&S.topics.date===today())return{list:S.topics.list,ai:true};
  // 기본 제안: 업종 기본 + 아직 안 쓴 좋은 자료로 만든 주제
  const ug=unusedGood().sort((a,b)=>(b.pinned-a.pinned)||(b.quality-a.quality));
  const base=(IND[S.profile.industry]?IND[S.profile.industry].topics:[]).map(t=>{const ids=Object.values(M).filter(usable).filter(m=>m.kind===t.kind).sort((a,b)=>a.used-b.used).slice(0,2).map(m=>m.id);return Object.assign({},t,{matIds:ids,basis:[{k:'업종',v:'기본 제안'}].concat(ids.length?[{k:'자료',v:`${ids.length}개 연결`}]:[])});});
  if(ug[0]){base[2]={title:`${(ug[0].menu[0]||ug[0].summary.split(/[,·:]/)[0]).slice(0,16)} 보여주기`,why:'아직 한 번도 안 쓴 좋은 자료예요',tag:ug[0].kind,kind:ug[0].kind,matIds:[ug[0].id],basis:[{k:'자료',v:'아직 안 씀'},{k:'사진 품질',v:Math.round(ug[0].quality*100)+'점'}]};}
  return{list:base,ai:false};
}
function curQuestion(){const qs=IND[S.profile.industry]?IND[S.profile.industry].questions:['오늘 손님에게 알리고 싶은 것이 있나요?'];return qs[(S.qIndex||0)%qs.length];}
function activeQuestion(){const q=(UI.qAsk!=null?UI.qAsk:curQuestion()).trim();return q;}
function weekPosts(){const now=new Date();const mon=new Date(now);mon.setHours(0,0,0,0);mon.setDate(now.getDate()-((now.getDay()+6)%7));return S.posts.filter(p=>p.when>=mon.getTime());}
function inboxCard(it){
  const m=M[it.mat];const th=m&&m.thumb?`<img src="${m.thumb}" alt="" style="width:48px;height:48px;border-radius:10px;object-fit:cover;flex:none">`:'';
  if(it.type==='priceChange')return `<div class="list-row">${th}<span style="flex:1"><b>${esc(it.item)}</b> 가격이 ${won(it.from)} → <b>${won(it.to)}</b>로 바뀌었나요? <span class="xs muted">(새 메뉴판 사진에서 읽음)</span></span><button class="btn sm dark" data-act="inYes" data-i="${it.id}">바뀌었어요</button><button class="btn sm ghost" data-act="inNo" data-i="${it.id}">아니에요</button></div>`;
  if(it.type==='menuNew')return `<div class="list-row">${th}<span style="flex:1">새 메뉴 <b>${esc(it.item)} ${won(it.to)}</b>를 매장 정보에 넣을까요?</span><button class="btn sm dark" data-act="inYes" data-i="${it.id}">넣기</button><button class="btn sm ghost" data-act="inNo" data-i="${it.id}">아니요</button></div>`;
  if(it.type==='event')return `<div class="list-row">${th}<span style="flex:1">이벤트 <b>${esc(it.title)}</b> · 끝나는 날 <label class="sr" for="ev${it.id}">끝나는 날</label><input type="date" id="ev${it.id}" class="inp" style="width:auto;min-height:36px;padding:4px 8px;display:inline-block" value="${esc(it.ends)}"></span><button class="btn sm dark" data-act="inYes" data-i="${it.id}">저장</button><button class="btn sm ghost" data-act="inNo" data-i="${it.id}">무시</button></div>`;
  if(it.type==='face')return `<div class="list-row">${th}<span style="flex:1">사람 얼굴이 보이는 사진이에요. <b>동의받은 사진</b>일 때만 글에 써요.</span><button class="btn sm dark" data-act="inYes" data-i="${it.id}">동의받았어요</button><button class="btn sm ghost" data-act="inNo" data-i="${it.id}">쓰지 않기</button></div>`;
  return '';
}
function guideTipDismissed(){try{return localStorage.getItem('mj-guide-tip')==='1';}catch(_){return false;}}
function inboxChecks(){
  return (S.inbox||[]).filter(it=>it.type==='priceChange'||it.type==='menuNew'||it.type==='event').map(it=>{
    const m=M[it.mat];
    let title='확인할 내용이 있어요';
    if(it.type==='priceChange') title=`${it.item} 가격이 ${won(it.to)}으로 보여요`;
    if(it.type==='menuNew') title=`새 메뉴 '${it.item}'를 찾았어요`;
    if(it.type==='event'){const ends=String(it.ends||'');const mth=ends.match(/^(\d{4})-(\d{2})-(\d{2})$/);title=mth?`${it.title}가 ${Number(mth[2])}월 ${Number(mth[3])}일에 끝나요`:`${it.title} 끝나는 날을 확인해 주세요`;}
    return {id:it.id,title,thumb:m?matPhoto(m):''};
  });
}
function seedExampleChecks(){
  const latte=Object.values(M).find(m=>String(m.summary||'').includes('유자 라떼 한'));
  const mat=latte&&latte.id;
  S.inbox=[
    {id:'ex-price',type:'priceChange',item:'유자 라떼',from:5800,to:6000,mat},
    {id:'ex-menu',type:'menuNew',item:'자몽 에이드',to:5500,mat},
    {id:'ex-event',type:'event',title:'겨울 이벤트',ends:'2026-12-31',mat},
  ];
}
function viewV2Today(){
  const topics=curTopics().list.slice(0,3).map(item=>({tag:item.tag||item.kind||'주제',title:item.title,why:item.why||''}));
  const flow=v2DraftInProgress()?UI.flow:null;
  const photo=flow&&flow.photoMat&&M[flow.photoMat]&&M[flow.photoMat].thumb||'';
  const req=reqStatus();
  const faces=(S.inbox||[]).filter(item=>item.type==='face');
  const guideDone=guideTipDismissed();
  const todos=[
    {title:'가게 정보 채우기',detail:req.missing.length?`2분이면 돼요 · ${req.total}개 중 ${req.done}개 채움`:'채웠어요',done:!req.missing.length,act:'openSetup',icon:'store'},
    ...(faces.length?[{title:`얼굴 나온 사진 ${faces.length}장 확인`,detail:'동의받은 사진만 글에 써요',done:false,act:faces[0]&&faces[0].mat?'editMat':'nav',value:faces[0]&&faces[0].mat?faces[0].mat:'library',icon:'face'}]:[]),
    {title:'3분 사용법 보기',detail:guideDone?'다 봤어요':'사용법에서 채널 만드는 법도 볼 수 있어요',done:guideDone,act:'v2OpenGuide',icon:'book'},
  ];
  const mats=Object.values(M).filter(m=>m&&m.thumb&&!m.archived);
  const quota=freeMode&&FREE_QUOTA?`무료 사용 · 글 세트 ${FREE_QUOTA.used}/${FREE_QUOTA.limit}회 · 쇼츠 ${FREE_QUOTA.shortsUsed||0}/${FREE_QUOTA.shortsLimit||2}편`:QUOTA?formatMemberQuota(QUOTA):'';
  const greeting=!exampleMode&&!S.setupDone&&!S.posts.length&&!flow;
  return viewV2Home({
    greeting,shop:S.profile.name||'',quota,quotaHref:AUTH.user&&!guestMode?'/billing':'/pricing',
    draft:flow?{title:String(flow.topic||'').trim(),step:v2StepName(flow)+(v2StepName(flow).indexOf('4/4')===0?' · 블로그 직접 올리기 남음':''),photo,when:v2WhenLabel(flow.startedAt||0)}:null,
    todos,topics,question:activeQuestion(),answer:UI.qDraft||'',showMic:!!cap.dict,
    weekCount:weekPosts().length,weekGoal:3,photoCount:mats.length,storyCount:(S.stories||[]).length,thumbs:mats.slice(0,3).map(m=>m.thumb),
    checks:inboxChecks(),
  });
}
function viewHome(){
  if(useCreateV2()) return viewV2Today();
  const t=curTopics(),wk=weekPosts().length,goal=3;
  const mats=Object.values(M),photos=mats.filter(m=>m.thumb&&!m.archived&&m.rep).length,ug=unusedGood().length,pend=mats.filter(m=>m.status==='pending').length;
  const lastPost=S.posts[S.posts.length-1];
  const reward=lastPost&&lastPost.mats&&lastPost.mats.length?`지난 글 ‘${lastPost.topic}’에 자료 ${lastPost.mats.length}개를 썼어요.`:'';
  const weekText=wk?(reward||`${wk}건을 올렸어요. ${wk>=goal?'목표를 채웠어요.':'하루 한 개면 충분해요.'}`):'아직 작성한 글이 없어요. 첫 글을 가볍게 시작해 보세요.';
  const libText=pend?`${pend}개를 정리하고 있어요. 끝나면 추천에 들어가요.`:(photos||S.stories.length||ug)?`사진 ${photos}개, 이야기 ${S.stories.length}개${ug?`, 아직 안 쓴 좋은 사진 ${ug}개`:''}를 새 글에 다시 쓸 수 있어요.`:'이전에 올린 사진이나 저장한 자료가 있다면 새 글을 만들 때 다시 활용할 수 있어요.';
  const notice=exampleMode?'예시 가게예요. 바꾼 내용은 이번 접속에서만 보이고, 다시 들어오면 처음 예시로 돌아가요.':USE_RDS&&AUTH.user?'내 계정에 안전하게 저장돼요.':DB_STATUS==='ok'?'로그인하면 오늘 화면이 내 계정에 저장돼요.':'서버 DB 연결 전에는 이 브라우저에만 저장돼요.';
  return `<div class="home">
  ${!exampleMode&&!S.setupDone&&!guideTipDismissed()?`<div class="banner info" role="status"><span>처음이세요? 3분이면 사용법을 알 수 있어요</span><a class="btn sm" href="/guide">사용법 보기</a><button class="btn sm ghost" type="button" data-act="hideGuideTip" aria-label="닫기">×</button></div>`:''}
  ${exampleMode?`<div class="banner info"><span>예시 가게예요. 샘플 글만 보여 주고, AI로 새로 만들지 않아요. 다시 들어오면 처음 예시로 돌아가요.</span></div>`:S.example?`<div class="banner info"><span>지금은 <b>예시 매장(온기카페)</b>이에요. 그대로 눌러보셔도 되고, 내 가게로 바꿔도 돼요.</span><button class="btn sm" data-act="reset">내 가게로 시작</button></div>`:''}
  ${exampleMode?'':UI.sampleOff?`<div class="banner warn"><span>사진으로 SNS를 만들려면 AI를 연결해 주세요. 사진을 고른 뒤에도 연결할 수 있어요.</span><button class="btn sm" data-act="nav" data-v="store">AI 설정</button></div>`:''}
  ${!S.example&&reqStatus().missing.length?`<div class="banner warn"><span>필수 정보 <b>${reqStatus().missing.length}개</b>가 비어 있어요. 채워야 우리 가게에 맞는 글이 나와요.</span><button class="btn sm" data-act="openSetup">2분 만에 채우기</button></div>`:''}
  ${S.inbox.length?`<section class="card stack" style="border-color:var(--accent)"><div class="row between"><h2>확인할 것 ${S.inbox.length}건</h2><span class="muted xs">올린 자료에서 찾았어요. 확인한 것만 글에 써요</span></div><div>${S.inbox.slice(0,UI.inboxOpen?50:3).map(inboxCard).join('')}</div>${S.inbox.length>3&&!UI.inboxOpen?`<button class="btn sm ghost" data-act="inboxAll">모두 보기</button>`:''}</section>`:''}
  <div class="home-top">
    <div>
      <h1>오늘</h1>
      <p class="home-sub">오늘의 이야기를 편한 방법으로 시작해 보세요.</p>
      ${quotaLine()}
    </div>
    <button class="home-help" type="button" data-act="homeHelp">? 이용 방법</button>
  </div>
  <div class="home-start">
    <button class="home-card primary" type="button" data-act="homePhoto">
      <span class="home-ico">${ic('cam',24)}</span>
      <h2>사진으로 시작하기</h2>
      <p>오늘 찍은 사진이나 가지고 있는 사진을 고르고<br>사진에 맞는 글을 만들어 보세요.</p>
      <span class="home-go">사진 선택하기 →</span>
    </button>
    <button class="home-card" type="button" data-act="scrollTopics">
      <span class="home-ico">${ic('edit',24)}</span>
      <h2>글부터 시작하기</h2>
      <p>사진이 없어도 괜찮아요.<br>쓰고 싶은 주제를 먼저 정하고 시작할 수 있어요.</p>
      <span class="home-go">주제 선택하기 →</span>
    </button>
  </div>
  <section class="home-rec" id="homeTopics">
    <div class="home-sec">
      <div><h2>무엇을 쓸지 고민되시나요?</h2><p>${t.ai?'매장 정보·가게 이야기·자료함·최근 글을 보고 골랐어요.':'자주 쓰는 주제 중 하나를 고르면 바로 시작할 수 있어요.'}</p></div>
      <button class="home-more" type="button" data-act="aiTopics">${t.ai?'다른 주제 보기 →':'우리 가게 맞춤 추천 →'}</button>
    </div>
    <div class="home-list">${t.list.map((x,i)=>{const n=(x.matIds||[]).length;return `
      <button class="home-topic" type="button" data-act="pickTopic" data-i="${i}">
        <span class="badge">${esc(x.tag||x.kind||'주제')}</span>
        <span class="main"><span class="title">${esc(x.title)}</span><span class="desc">${esc(x.why)}${n?` · 자료 ${n}개 연결`:''}</span></span>
        <span class="arrow">›</span>
      </button>`;}).join('')}</div>
  </section>
  <section class="home-q">
    <div class="home-qtop"><span class="qbadge">오늘의 질문</span><span class="qmeta">30초 · 답변이 새로운 글감이 돼요</span></div>
    <h3>${esc(activeQuestion())}</h3>
    <textarea id="qAns" class="inp" rows="3" placeholder="말하듯 편하게 적어주세요">${esc(UI.qDraft)}</textarea>
    <div class="home-q-actions">
      <span>짧게 적어도 괜찮아요. 나중에 글로 다듬을 수 있어요.</span>
      <span class="home-q-btns">${cap.dict?`<button class="btn sm mic ${dictTarget==='qAns'?'on':''}" type="button" data-act="dict" data-t="qAns">${ic('mic',16)}${dictTarget==='qAns'?'듣는 중':'말로 답하기'}</button>`:''}<button class="btn sm ghost" type="button" data-act="nextQ">다른 질문</button><button class="btn sm dark" type="button" data-act="saveQ">저장</button></span>
    </div>
  </section>
  <div class="home-bottom">
    <div class="home-mini">
      <h3>이번 주 글</h3>
      <p>${esc(weekText)}${pendingActions().length?` 할 일 ${pendingActions().length}개가 있어요.`:''}</p>
      <div class="home-bar"><i style="width:${Math.min(100,wk/goal*100)}%"></i></div>
      <p>${wk} / ${goal}건</p>
      <div class="home-mini-go"><button class="home-more" type="button" data-act="nav" data-v="status">현황 보기 →</button></div>
    </div>
    <div class="home-mini">
      <h3>자료함</h3>
      <p>${pend?`<span class="row small"><span class="spinner s"></span>${esc(libText)}</span>`:esc(libText)}</p>
      <div class="home-mini-go"><button class="home-more" type="button" data-act="nav" data-v="library">자료함 열기 →</button></div>
    </div>
  </div>
  <div class="home-notice">${esc(notice)}</div>
  </div>`;
}

/* =========================================================
   화면: 자료함
   ========================================================= */
function matTitle(m){
  if(m.menu&&m.menu[0]) return m.menu[0];
  const s=(m.summary||'').split(/[,，.·]/)[0].trim();
  return (s||'자료').slice(0,24);
}
function matBadge(m,n){
  if(m.status==='pending') return '정리 중';
  if(m.status==='error') return '정리 실패';
  if(m.pinned) return '자주 써요';
  if(m.faces) return '얼굴';
  if(m.src==='doc') return '문서';
  if(n>1) return `비슷한 사진 ${n}장`;
  return m.kind||'분류 전';
}
async function ensureLibraryPhotoPreviews(){
  if(guestMode||exampleMode||!AUTH.user||UI.libPreviewBusy||UI.libPreviewDone) return;
  const missing=Object.values(M).filter(m=>m&&m.src==='photo'&&!m.thumb);
  if(!missing.length){UI.libPreviewDone=true;return;}
  UI.libPreviewBusy=true;
  try{
    const need=new Set(missing.map(m=>m.id));
    let before;
    for(let page=0;page<8&&need.size;page++){
      const result=await listMemberFiles(before);
      for(const file of result.files||[]){
        if(!need.has(file.materialId)||file.role==='video') continue;
        UI.libPreview=UI.libPreview||{};
        UI.libPreview[file.materialId]=await memberFileUrl(file.id);
        need.delete(file.materialId);
      }
      if(!result.hasMore||!result.files||!result.files.length) break;
      before=result.files[result.files.length-1];
    }
    UI.libPreviewDone=true;
    if(UI.view==='library') render();
  }catch(_){}
  finally{UI.libPreviewBusy=false;}
}
function viewLibrary(){
  void ensureLibraryPhotoPreviews();
  if(useCreateV2()) return viewV2LibraryScreen();
  const all=Object.values(M).filter(m=>m.src!=='video').sort((a,b)=>b.at-a.at);
  const f=UI.filter;
  const shown=all.filter(m=>!m.archived);
  const counts={};shown.forEach(m=>{counts[m.kind]=(counts[m.kind]||0)+1;});
  const unusedN=shown.filter(m=>m.excluded).length;
  const archN=all.filter(m=>m.archived).length;
  const groupCount=g=>g?all.filter(x=>x.group===g).length:1;
  let list=all.filter(m=>f==='보관함'?m.archived:!m.archived&&(f==='전체'||m.kind===f||(f==='쓰지 않음'&&m.excluded)));
  const q=(UI.libQ||'').trim().toLowerCase();
  if(q) list=list.filter(m=>[m.summary,m.kind,m.text,(m.tags||[]).join(' '),(m.menu||[]).join(' ')].join(' ').toLowerCase().includes(q));
  if(UI.libSort==='pin') list.sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.at-a.at);
  const sortLabel=UI.libSort==='pin'?'자주 쓰는 순':'최근 추가한 순';
  const notice=exampleMode?'예시 가게예요. 바꾼 내용은 이번 접속에서만 보이고, 다시 들어오면 처음 예시로 돌아가요.':USE_RDS&&AUTH.user?'내 계정에 안전하게 저장돼요.':DB_STATUS==='ok'?'로그인하면 자료가 내 계정에 저장돼요.':'서버 DB 연결 전에는 이 브라우저에만 저장돼요.';
  const filters=[['전체',shown.length],...KINDS.map(k=>[k,counts[k]||0]),['쓰지 않음',unusedN],['보관함',archN]];
  const empty=q?'찾는 자료가 없어요.':f==='보관함'?'보관함이 비어 있어요.':f==='쓰지 않음'?'쓰지 않음으로 둔 자료가 없어요.':'아직 자료가 없어요. 메뉴·공간·만드는 과정·손님 후기 캡처를 올려보세요.';
  return `<div class="libp">
  <div class="libp-head">
    <div><h1>자료함</h1><p class="libp-lead">사진, 메뉴판, 글감을 모아두고 새 글을 만들 때 바로 활용하세요.</p><p class="libp-note">${esc(notice)}</p></div>
    <button class="libp-add" type="button" data-act="libAdd">＋ 자료 추가</button>
  </div>
  ${!guestMode&&!exampleMode&&AUTH.user?'<section id="member-media-library" class="card stack"></section>':''}
  <div class="libp-quick">
    <div class="libp-box">
      ${UI.photoBusy?uploadStatusHtml():''}
      <h2>새 자료를 넣어보세요</h2>
      <p>사진이나 파일, 글을 모아두면 새 글을 만들 때 바로 활용할 수 있어요.</p>
      <div class="libp-actions">
        <button class="btn primary" type="button" data-act="upload">${ic('box',16)}사진·파일 올리기</button>
        <button class="btn" type="button" data-act="textMat">${ic('text',16)}글 붙여넣기</button>
      </div>
      <button class="libp-link" type="button" data-act="libHelp" aria-expanded="${UI.libHelp?'true':'false'}">무엇을 올리면 좋나요?</button>
      ${UI.libHelp?`<div class="libp-help"><b>무엇을 올리면 좋나요?</b><div class="libp-helpgrid"><div><strong>사진</strong><span>메뉴, 매장 안팎, 만드는 과정, 사람(동의받은 경우). JPG·PNG, 여러 장 한 번에.</span></div><div><strong>파일</strong><span>메뉴판, 전단지, 가격표, 안내문. PDF는 앞 5쪽, Word·Excel·텍스트도 읽을 수 있어요.</span></div><div><strong>글</strong><span>손님 후기, 예전에 쓴 블로그 글, 공지 문구처럼 다시 활용할 내용.</span></div></div><p>한글(hwp)·파워포인트는 아직 못 읽어요. PDF로 저장하거나 사진으로 찍어 올려주세요. 파일 속 가격·이벤트는 확인한 뒤에만 써요.</p></div>`:''}
    </div>
    <div class="libp-box libp-guide">
      <h2>이렇게 정리해요</h2>
      <ul>
        <li>비슷한 사진은 묶어 잘 나온 한 장만 써요.</li>
        <li>메뉴·공간·사람·과정·이벤트처럼 분류를 붙여요.</li>
        <li>얼굴이 보이면 동의 전까지 쓰지 않아요.</li>
        <li>3개월 안 쓴 자료와 끝난 이벤트는 보관함으로 옮겨요.</li>
      </ul>
    </div>
  </div>
  <div class="libp-search">
    <label class="sr" for="libQ">자료 검색</label>
    <input id="libQ" class="inp" placeholder="자료 이름이나 내용을 검색하세요" value="${esc(UI.libQ||'')}">
    <button class="btn" type="button" data-act="libSort">${sortLabel} ▾</button>
  </div>
  <div class="libp-filters" role="tablist">${filters.map(([k,n])=>`<button class="libp-filter" type="button" role="tab" aria-selected="${f===k}" data-act="filter" data-v="${k}">${k}${n?` ${n}`:''}</button>`).join('')}</div>
  <div class="libp-sec"><h2>내 자료</h2><span>${sortLabel}</span></div>
  ${list.length?`<div class="libp-grid">${list.map(m=>{
    const n=groupCount(m.group);
    const title=matTitle(m);
    const meta=[m.kind||'분류 전'].concat(m.menu||[]).join(' · ');
    const more=UI.libMore===m.id;
    return `<article class="libp-card ${m.excluded?'excl':''}">
      <div class="libp-thumb">${matPhoto(m)?`<img src="${matPhoto(m)}" data-mid="${m.id}" alt="${esc(m.summary||title)}" decoding="sync" style="${m.src==='doc'?'object-fit:contain;background:#fff':''}">`:`<span class="libp-glyph">${ic('text',32)}</span>`}
        <span class="libp-badge">${esc(matBadge(m,n))}</span>
        ${m.archived?'':`<button class="libp-fav" type="button" data-act="pin" data-v="${m.id}" aria-pressed="${m.pinned}" aria-label="${m.pinned?'고정 해제':'자주 써요'}">${m.pinned?'★':'☆'}</button>`}
      </div>
      <div class="libp-body">
        <div class="libp-meta">${esc(meta)}</div>
        <div class="libp-title">${esc(title)}</div>
        <div class="libp-desc">${esc(m.summary||(m.text||'').slice(0,80)||'정리하는 중이에요')}</div>
        <div class="libp-used">${m.used?`글에 ${m.used}번 씀 · 마지막 ${fmtDay(m.lastUsed)}`:'아직 안 씀'}${m.ends?` · ${esc(m.ends)}까지`:''}</div>
        ${m.status==='manual'?`<label class="sr" for="k${m.id}">종류</label><select id="k${m.id}" class="inp" data-kind="${m.id}">${KINDS.map(k=>`<option ${m.kind===k?'selected':''}>${k}</option>`).join('')}</select>`:''}
        ${m.fileError?`<p class="small" role="alert">${esc(m.fileError)}</p>${photoFiles.has(m.id)?`<button type="button" class="btn sm" data-act="retryPhotoStore" data-v="${m.id}">원본 저장 다시 시도</button>`:''}`:''}
        <div class="libp-cardacts">
          ${m.archived?`<button class="use" type="button" data-act="unarchive" data-v="${m.id}">꺼내기</button>`:`<button class="use" type="button" data-act="useMat" data-v="${m.id}">이 자료로 글쓰기</button><button type="button" data-act="excl" data-v="${m.id}" aria-pressed="${m.excluded}">${m.excluded?'다시 쓰기':'쓰지 않음'}</button>`}
          <button type="button" data-act="libMore" data-v="${m.id}" aria-expanded="${more}" aria-label="더보기">⋯</button>
          ${more?`<div class="libp-more">${m.status!=='pending'?`<button type="button" data-act="editMat" data-v="${m.id}">수정</button>`:''}<button type="button" data-act="delMat" data-v="${m.id}">지우기</button></div>`:''}
        </div>
      </div>
    </article>`;
  }).join('')}</div>`:`<div class="libp-empty">${empty}</div>`}
  </div>`;
}

/* =========================================================
   화면: 우리 가게 (기본 정보 + 업종 항목 + 채널)
   ========================================================= */
function reqChipsHtml(){
  const p=S.profile,T=IND[p.industry],f=p.fields||{};
  return T.req.map(r=>{const v=f[r.k];const has=x=>Array.isArray(v)?v.includes(x):v===x;const ok=Array.isArray(v)?v.length>0:!!v;
    return `<div class="stack" style="gap:6px"><span class="lbl">${r.label} ${ok?'<span class="chip good">✓</span>':'<span class="chip warn">필수</span>'} <span class="muted xs">${r.type==='one'?'하나 고르기':'여러 개 가능'}</span></span>
      <div class="row" style="gap:6px">${r.options.map(o=>`<button class="tab" style="height:40px" aria-pressed="${has(o)}" aria-selected="${has(o)}" data-act="fieldChip" data-k="${r.k}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div></div>`;}).join('');
}
function itemsHtml(){
  const p=S.profile,T=IND[p.industry],providers=UI.aiStatus?.providers||[];
  return `<div class="row between"><span class="lbl">${T.item} · 가격 ${T.itemOptional?'<span class="muted xs">(선택 · 수강료를 공개하지 않으면 비워두세요)</span>':p.menu.length?'<span class="chip good">✓</span>':'<span class="chip warn">필수 · 1개 이상</span>'}</span><button class="btn sm" data-act="menuPhoto" ${UI.menuBusy?'disabled':''}>${ic('cam',16)}${T.sheet} 사진으로 채우기</button></div>
    <div class="stack" style="gap:6px"><label class="lbl" for="menuProvider">${T.sheet} 사진을 읽을 AI</label><select id="menuProvider" class="inp" ${UI.aiLoading?'disabled':''}><option value="off" ${UI.aiProvider==='off'?'selected':''}>AI 선택</option>${providers.map(pr=>`<option value="${pr.id}" ${UI.aiProvider===pr.id?'selected':''} ${pr.configured?'':'disabled'}>${esc(pr.label)}${pr.configured?'':' · 연결 설정 필요'}</option>`).join('')}</select><p class="xs muted">사진을 읽은 뒤 이름·가격을 확인하고 등록해요. 선택한 사진은 해당 AI로 전달돼요.</p>${!providers.some(pr=>pr.configured)?'<p class="small muted">AI 연결 설정이 필요해요. 서비스 관리자에게 연결을 요청하거나 아래에서 직접 입력해 주세요.</p><button class="btn sm" data-act="refreshAi">AI 연결 상태 다시 확인</button>':''}</div>
    ${UI.photoBusy?uploadStatusHtml():''}
    ${UI.menuSource&&!UI.photoBusy?`<div class="upload-preview"><img src="${UI.menuSource.dataUrl}" alt="업로드한 ${esc(T.sheet)}" decoding="sync"><span>${esc(UI.menuSource.name)}</span></div>`:''}
    ${UI.menuBusy&&!UI.photoBusy?`<div class="upload-status" role="status"><div class="spinner"></div><b>${esc(T.sheet)} 사진을 읽고 있어요</b><button class="btn sm" data-act="menuStop">읽기 취소</button></div>`:''}
    ${UI.menuError?`<div class="banner warn" role="alert">${esc(UI.menuError)}</div>`:''}
    ${UI.menuSource&&!UI.menuBusy&&!UI.menuReview?'<button class="btn sm" data-act="menuRetry">선택한 사진 다시 읽기</button>':''}
    ${UI.menuReview?`<div class="stack" id="menuReview" style="padding:14px;border:1px solid var(--line);border-radius:12px"><b>사진에서 ${UI.menuReview.length}개를 읽었어요. 확인 후 등록해 주세요.</b><p class="small muted">이름과 가격을 바로 고칠 수 있어요. 가격을 못 읽은 항목은 체크하지 않았어요. 같은 메뉴는 가격만 갱신해요.</p>${UI.menuReview.map((m,i)=>`<div style="display:grid;grid-template-columns:24px minmax(0,1fr);gap:8px;align-items:center"><input type="checkbox" data-mr="${i}" ${m.ok?'checked':''} aria-label="${esc(m.name)} 등록"><div class="grid2" style="gap:8px"><label class="stack small" style="gap:4px">${i+1}. ${T.item} 이름<input class="inp" data-mr-name="${i}" value="${esc(m.name)}"></label><label class="stack small" style="gap:4px">가격(원)<input class="inp" inputmode="numeric" data-mr-price="${i}" value="${esc(m.price)}" placeholder="가격 확인 필요"></label></div></div>`).join('')}<div class="row"><button class="btn primary" data-act="menuApply">체크한 메뉴 등록</button><button class="btn sm ghost" data-act="menuCancel">취소</button></div></div>`:''}
    <div>${p.menu.map((m,i)=>`<div class="list-row"><span style="flex:1">${esc(m.name)}</span><b style="font-variant-numeric:tabular-nums">${won(m.price)}</b><button class="btn sm ghost" data-act="delMenu" data-i="${i}" aria-label="${esc(m.name)} 지우기">${ic('trash',16)}</button></div>`).join('')||`<p class="muted small">${T.sheet} 사진을 찍으면 AI가 읽어 채워요. 가격이 없으면 글에 가격을 쓰지 않아요.</p>`}</div>
    <div class="row" style="flex-wrap:nowrap"><label class="sr" for="mName">${T.item} 이름</label><input id="mName" class="inp" placeholder="${esc(T.itemPh)}"><label class="sr" for="mPrice">가격</label><input id="mPrice" class="inp" inputmode="numeric" placeholder="가격(원)" style="max-width:120px"><button class="btn" data-act="addMenu">추가</button></div>`;
}
function strengthsHtml(){
  const p=S.profile,T=IND[p.industry],e=UI.storeEdit;
  return `<div>${p.strengths.map((s,i)=>e&&e.i===i?`<div class="stack" style="padding:10px 0"><label class="sr" for="strEdit">장점 고치기</label><input id="strEdit" class="inp" value="${esc(s)}"><div class="row" style="justify-content:flex-end"><button class="btn sm ghost" data-act="cancelEdit">취소</button><button class="btn sm dark" data-act="saveStr" data-i="${i}">저장</button></div></div>`
      :`<div class="list-row"><span class="chip accent">${i+1}</span><span style="flex:1">${esc(s)}</span><button class="btn sm ghost" data-act="editStr" data-i="${i}" aria-label="고치기">${ic('edit',16)}</button><button class="btn sm ghost" data-act="delStr" data-i="${i}" aria-label="지우기">${ic('trash',16)}</button></div>`).join('')}</div>
    <div class="row" style="flex-wrap:nowrap"><label class="sr" for="strNew">새 장점</label><input id="strNew" class="inp" placeholder="손님이 여기를 고를 이유 한 가지"><button class="btn" data-act="addStr">추가</button></div>
    <div class="stack" style="gap:6px"><span class="xs muted">예시를 누르면 칸에 들어가요. 우리 가게에 맞게 고쳐서 추가하세요.</span><div class="row" style="gap:6px">${T.strengthsEx.map(x=>`<button class="tab" style="height:36px;font-size:13px" data-act="strEx" data-v="${esc(x)}">+ ${esc(x)}</button>`).join('')}</div></div>`;
}
function viewSetup(){
  const st=UI.setupStep||1,p=S.profile,T=IND[p.industry];
  const steps=['업종','기본 정보',`${T.label} 정보`,'우리 가게 자랑'];
  const can={1:!!UI.indPicked||S.setupDone,2:!!(p.name.trim()&&p.area.trim()&&p.hours.trim()),3:T.req.every(r=>{const v=(p.fields||{})[r.k];return Array.isArray(v)?v.length:!!v;})&&(T.itemOptional||p.menu.length>0),4:p.strengths.length>0}[st];
  const miss3=T.req.filter(r=>{const v=(p.fields||{})[r.k];return !(Array.isArray(v)?v.length:v);}).map(r=>r.label).concat(!T.itemOptional&&!p.menu.length?[T.item+' 1개']:[]);
  const need={1:'업종을 골라주세요',2:'이름·동네·영업시간을 적어주세요',3:`남은 것: ${miss3.join(', ')}`,4:'자랑을 1개 이상 넣어주세요'}[st];
  let body='';
  if(st===1)body=`<h1>어떤 가게인가요?</h1><p class="muted">업종에 맞는 질문만 드릴게요. 나중에 바꿀 수 있어요.</p>
    <div class="grid3">${visibleIndustries().map(k=>`<button class="card stack" style="text-align:left;gap:4px;${(UI.indPicked||S.setupDone)&&p.industry===k?'border:2px solid var(--accent);background:var(--accent-soft)':''}" data-act="setInd" data-v="${k}" aria-pressed="${p.industry===k}"><b style="font-size:17px">${IND[k].label}</b><span class="small muted">${IND[k].desc}</span></button>`).join('')}</div>`;
  if(st===2)body=`<h1>기본 정보</h1><p class="muted">손님이 찾아올 때 꼭 필요한 것만 받아요.</p>
    <div class="card stack"><div class="grid2" style="gap:12px">
      <div class="stack" style="gap:6px"><label class="lbl" for="pName">${p.industry==='academy'?'학원 이름':p.industry==='hospital'?'병원 이름':'가게 이름'}</label><input id="pName" class="inp" data-field="name" value="${esc(p.name)}"></div>
      <div class="stack" style="gap:6px"><label class="lbl" for="pArea">동네</label><input id="pArea" class="inp" data-field="area" value="${esc(p.area)}" placeholder="예) 성수동"></div>
      <div class="stack" style="gap:6px"><label class="lbl" for="pHours">${p.industry==='academy'?'운영 시간':p.industry==='hospital'?'진료 시간':'영업시간'}</label><input id="pHours" class="inp" data-field="hours" value="${esc(p.hours)}" placeholder="${p.industry==='hospital'?'예) 평일 09:00–18:00, 토 09:00–13:00, 일요일 휴진':'예) 매일 10:00–21:00, 월요일 휴무'}"></div>
      <div class="stack" style="gap:6px"><span class="lbl">글 말투</span><div class="row">${[['warm','다정하게'],['clean','깔끔하게'],['fun','유쾌하게']].map(([k,l])=>`<button class="tab" aria-pressed="${p.tone===k}" aria-selected="${p.tone===k}" data-act="tone" data-v="${k}">${l}</button>`).join('')}</div></div>
    </div></div>`;
  if(st===3)body=`<h1>${T.label}라면 꼭 필요한 정보</h1><p class="muted">눌러서 고르기만 하면 돼요. 손님이 가장 많이 묻는 것들이에요.</p>
    <div class="card stack">${reqChipsHtml()}</div><div class="card stack">${itemsHtml()}</div>`;
  if(st===4)body=`<h1>우리 가게 자랑</h1><p class="muted">손님이 다른 곳 대신 여기를 고를 이유예요. 1개면 시작할 수 있고, 3개면 좋아요.</p><div class="card stack">${strengthsHtml()}</div>`;
  return `<div class="stack" style="gap:8px;max-width:820px;width:100%;margin:0 auto">
    <div class="row between"><span class="small muted">처음 설정 · ${st}/4 · ${steps[st-1]}</span>${S.setupDone?`<button class="btn sm ghost" data-act="nav" data-v="store">닫기</button>`:''}</div>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px">${steps.map((_,i)=>`<i style="height:6px;border-radius:9px;background:${i<st?'var(--accent)':'var(--line)'}"></i>`).join('')}</div>
    ${body}
    <div class="row between" style="margin-top:8px">${st>1?`<button class="btn" data-act="setupStep" data-v="${st-1}">이전</button>`:'<span></span>'}
      <button id="setupNext" class="btn ${can?'primary ':''}lg" data-act="${st<4?'setupStep':'setupDone'}" data-v="${st+1}" ${can?'':'disabled'}>${can?(st<4?'다음':'다 됐어요, 시작하기'):need}</button></div>
  </div>`;
}
function v2StoreSaveLabel(){return UI.v2Save==='error'?'저장하지 못했어요 · 다시 시도':UI.v2Save==='saved'?'저장됨':UI.v2Save==='saving'?'저장 중':'';}
function markV2StoreSave(){
  if(!useCreateV2()||!UI.v2Panel) return;
  UI.v2Save='saving';
  const el=document.getElementById('mj-v2-store-save');
  if(el){el.hidden=false; el.textContent='저장 중';}
  Promise.resolve(persist(true)).then(ok=>{
    UI.v2Save=ok===false?'error':'saved';
    const next=document.getElementById('mj-v2-store-save');
    if(next){next.hidden=false; next.textContent=v2StoreSaveLabel();}
  });
}
function v2TraitsOk(p){
  const T=IND[p.industry]; if(!T) return false;
  const f=p.fields||{};
  return T.req.every(r=>Array.isArray(f[r.k])?f[r.k].length>0:!!f[r.k]);
}
function v2MenuOk(p){const T=IND[p.industry]; return !T||!!T.itemOptional||(p.menu||[]).length>0;}
function v2ShopProgress(){
  const p=S.profile;
  return v2ShopSteps({industryPicked:!!(p.industryPicked||p.name||S.setupDone||S.example),name:p.name||'',area:p.area||'',hours:p.hours||'',traitsOk:v2TraitsOk(p),menuOk:v2MenuOk(p),strengths:(p.strengths||[]).length,tone:p.tone||''});
}
function ensureV2Hours(){
  if(UI.v2Hours) return UI.v2Hours;
  const saved=String(S.profile.hours||'').trim();
  if(!saved){UI.v2Hours=v2DefaultHours();UI.v2HoursFree=false;UI.v2HoursText='';return UI.v2Hours;}
  const parsed=v2ParseHours(saved);
  if(parsed){UI.v2Hours=parsed;UI.v2HoursFree=false;UI.v2HoursText='';}
  else {UI.v2Hours=v2EmptyHours();UI.v2HoursFree=true;UI.v2HoursText=saved;}
  UI.v2HoursTouched=false;
  return UI.v2Hours;
}
function v2OfficialState(id){
  if(exampleMode) return S.conn[id]?'연결됨':'연결하기';
  const gate=channelGate(id);
  if(gate==='loading') return '확인 중';
  if(gate==='preparing'||gate==='example') return gate==='example'?'연결됨':'준비 중';
  if(gate==='ready') return '연결됨';
  if(gate==='error') return '다시 확인';
  return '연결하기';
}
function v2MenuBusyHtml(){
  const T=IND[S.profile.industry];
  if(!T) return '';
  return `${UI.photoBusy?uploadStatusHtml():''}${UI.menuSource&&!UI.photoBusy?`<div class="upload-preview"><img src="${UI.menuSource.dataUrl}" alt="업로드한 ${esc(T.sheet)}" decoding="sync"></div>`:''}${UI.menuBusy&&!UI.photoBusy?`<div class="upload-status" role="status"><div class="spinner"></div><b>${esc(T.sheet)} 사진을 읽고 있어요</b></div>`:''}${UI.menuReview?`<div class="banner warn" style="flex-direction:column;align-items:stretch"><b>사진에서 읽은 내용이에요. 맞는 것만 체크해 주세요.</b>${UI.menuReview.map((m,i)=>`<label class="row small" style="gap:8px"><input type="checkbox" data-mr="${i}" ${m.ok?'checked':''}> ${esc(m.name)} · ${m.price?won(m.price):'가격 못 읽음'}</label>`).join('')}<div class="row"><button class="btn sm dark" data-act="menuApply">체크한 것 넣기</button><button class="btn sm ghost" data-act="menuCancel">취소</button></div></div>`:''}`;
}
function viewV2StoreScreen(){
  const p=S.profile,T=IND[p.industry]||IND.restaurant;
  if(UI.v2Step){
    ensureV2Hours();
    const icons={restaurant:'store',cafe:'msg',academy:'book',beauty:'sparkle',retail:'tag',hospital:'plus'};
    return viewV2Fill({
      step:UI.v2Step,edit:!!UI.v2FillEdit,save:UI.v2FillEdit?v2StoreSaveLabel():'',
      industry:p.industryPicked||p.name||S.example?p.industry:'',
      industries:visibleIndustries().map(id=>({id,label:IND[id].label,desc:IND[id].desc,icon:icons[id]||'store'})),
      nameLabel:p.industry==='academy'?'학원 이름':p.industry==='hospital'?'병원 이름':'가게 이름',
      name:p.name||'',area:p.area||'',hours:UI.v2Hours,hoursSaved:p.hours||'',hoursFree:!!UI.v2HoursFree,hoursText:UI.v2HoursText||'',
      traits:(T.req||[]).map(r=>({key:r.k,label:r.label,options:r.options,selected:Array.isArray((p.fields||{})[r.k])?(p.fields||{})[r.k]:((p.fields||{})[r.k]?[(p.fields||{})[r.k]]:[])})),
      item:T.item,itemPh:T.itemPh,sheet:T.sheet,
      menu:(p.menu||[]).map(m=>({name:m.name,price:won(m.price)})),
      menuBusy:v2MenuBusyHtml(),
      strengths:p.strengths||[],strengthEx:T.strengthsEx||[],tone:p.tone||'warm',
      shop:p.name||'',
      doneBits:[T.label,p.hours,`메뉴 ${(p.menu||[]).length}`,`자랑 ${(p.strengths||[]).length}`,({warm:'다정하게',clean:'깔끔하게',fun:'유쾌하게'}[p.tone]||'')].filter(Boolean),
    });
  }
  if(UI.v2Panel){
    const sns=p.sns||emptySns();
    const stories=(S.stories||[]).map((s,i)=>({q:s.q,a:s.a,index:i})).reverse();
    const banned=p.banned||[];
    const suggest=(V2_BAN_SUGGEST[p.industry]||V2_BAN_SUGGEST.cafe).concat(T.banned||[]).filter((w,i,a)=>a.indexOf(w)===i&&!banned.includes(w));
    return viewV2StorePanel({
      kind:UI.v2Panel,save:v2StoreSaveLabel(),
      extra:(T.extra||[]).map(([key,label,ph])=>({key,label,ph,value:(p.extra||{})[key]||''})),
      sns:SNS_FIELDS.map(x=>({key:x.k,label:x.label,ph:x.ph,value:sns[x.k]||''})),
      stories,banned,suggest,industryLabel:T.label,blogUrl:sns.blog||'',placeOn:!!S.conn.place,
      channels:['insta','shorts','threads','facebook'].map(id=>{const c=CHMAP[id];return {id,name:c.name,mark:c.mark,color:c.color,detail:v2OfficialState(id)==='준비 중'?'곧 연결할 수 있어요':'공식 로그인으로 연결 · 바로 올려요',state:v2OfficialState(id)};}),
      ai:UI.aiProvider||'off',aiBusy:!!(UI.aiLoading||UI.aiTesting),aiNote:UI.aiError||UI.aiTestMessage||(UI.aiLoading?'설정을 확인하고 있어요':''),
    });
  }
  const steps=v2ShopProgress();
  const filled=steps.filter(Boolean).length;
  const photo=(Object.values(M).find(m=>m&&m.thumb&&!m.archived)||{}).thumb||'';
  const traitText=(T.req||[]).flatMap(r=>{const v=(p.fields||{})[r.k];return Array.isArray(v)?v:v?[v]:[];}).slice(0,3).join(' · ');
  const snsCount=SNS_FIELDS.filter(x=>p.sns&&String(p.sns[x.k]||'').trim()).length;
  const aiLabel=UI.aiProvider==='anthropic'?'깔끔하게':UI.aiProvider==='openai'?'재치 있게':'AI 없이 예시 문구만';
  const quota=freeMode&&FREE_QUOTA?`글 세트 ${FREE_QUOTA.used}/${FREE_QUOTA.limit}회`:QUOTA?formatMemberQuota(QUOTA):'';
  const note=exampleMode?'예시 가게예요. 바꾼 내용은 이번 접속에서만 보이고, 다시 들어오면 처음 예시로 돌아가요.':guestMode?'무료 사용 중이에요. 가게 정보는 이 브라우저에만 남아요.':'';
  return viewV2Store({
    photo,name:p.name||'',line:[T.label,p.area,p.hours].filter(Boolean).join(' · '),filled,note,logout:!!AUTH.user&&!guestMode,
    rows:[
      {heading:'가게 정보',items:[
        {title:'기본 정보',detail:[T.label,p.name,p.area,p.hours].filter(Boolean).join(' · ')||'업종, 이름, 동네, 영업시간',act:'v2Edit',value:'2',ok:steps[0]&&steps[1]&&steps[2],need:!(steps[0]&&steps[1]&&steps[2]),icon:'store'},
        {title:'가게 특징',detail:traitText,act:'v2Edit',value:'4',ok:steps[3],need:!steps[3],icon:'star'},
        {title:T.item==='메뉴'?'대표 메뉴와 가격':T.item+'과 가격',detail:(p.menu||[]).slice(0,2).map(m=>m.name).join(' · '),act:'v2Edit',value:'5',ok:steps[4],need:!steps[4]&&!T.itemOptional,icon:'tag'},
        {title:'우리 가게 자랑',detail:(p.strengths||[]).slice(0,2).join(' · '),act:'v2Edit',value:'6',ok:steps[5],need:!steps[5],icon:'sparkle'},
        {title:'더 알려 주기',detail:((T.extra||[]).map(x=>x[1]).join(', ')||'선택')+' · 선택',act:'v2Panel',value:'extra',icon:'file'},
      ]},
      {heading:'글 설정',items:[
        {title:'글 말투',detail:({warm:'다정하게',clean:'깔끔하게',fun:'유쾌하게'}[p.tone]||''),act:'v2Edit',value:'7',ok:!!p.tone,icon:'text'},
        {title:'쓰지 말 표현',detail:(p.banned||[]).join(', '),act:'v2Panel',value:'words',icon:'x'},
        {title:'SNS 주소',detail:snsCount?`${snsCount}개 · 비우면 글에 넣지 않아요`:'비우면 글에 넣지 않아요',act:'v2Panel',value:'sns',icon:'link'},
        {title:'가게 이야기',detail:`오늘의 질문 답 ${(S.stories||[]).length}개`,act:'v2Panel',value:'stories',icon:'msg'},
      ]},
      {heading:'채널',items:[
        {title:'채널 연결',detail:'블로그는 복사해서 · SNS는 공식 연결',act:'v2Panel',value:'channels',icon:'link'},
      ]},
      {heading:'계정',items:[
        {title:'요금제',detail:quota,href:AUTH.user&&!guestMode?'/billing':'/pricing',act:'',icon:'card'},
        {title:'가입 정보',detail:AUTH.user&&!guestMode?'이름, 이메일, 비밀번호':'로그인하면 볼 수 있어요',act:'nav',value:AUTH.user&&!guestMode?'account':'login',icon:'user'},
        {title:'글 쓰는 AI',detail:aiLabel,act:'v2Panel',value:'ai',icon:'sparkle'},
        {title:'사용법',detail:'',href:'/guide',act:'',icon:'book'},
      ]},
    ],
  });
}
function viewStore(){
  if(useCreateV2()) return viewV2StoreScreen();
  const p=S.profile,T=IND[p.industry],r=reqStatus();
  const extra=(T&&T.extra)||[];
  const nameLabel=p.industry==='academy'?'학원 이름':p.industry==='hospital'?'병원 이름':'가게 이름';
  const hoursLabel=p.industry==='academy'?'운영 시간':p.industry==='hospital'?'진료 시간':'영업·운영 시간';
  const hoursPh=p.industry==='hospital'?'예) 평일 09:00–18:00, 토 09:00–13:00, 일요일 휴진':'예) 매일 10:00–21:00, 월요일 휴무';
  const notice=exampleMode?'예시 가게예요. 바꾼 내용은 이번 접속에서만 보이고, 다시 들어오면 처음 예시로 돌아가요.':USE_RDS&&AUTH.user?'내 계정에 안전하게 저장돼요.':DB_STATUS==='ok'?'로그인하면 가게 정보가 내 계정에 저장돼요.':'서버 DB 연결 전에는 이 브라우저에만 저장돼요.';
  const e=UI.storeEdit;
  const features=T?T.req.map(req=>{const v=(p.fields||{})[req.k];const has=x=>Array.isArray(v)?v.includes(x):v===x;
    return `<div class="st-label">${esc(req.label)} <span>· ${req.type==='one'?'하나 고르기':'여러 개 선택 가능'}</span></div>
      <div class="st-chips">${req.options.map(o=>`<button class="st-chip${has(o)?' on':''}" type="button" aria-pressed="${has(o)}" data-act="fieldChip" data-k="${req.k}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;}).join(''):'';
  const menuRows=p.menu.map((m,i)=>`<div class="st-saved"><span>${esc(m.name)}</span><b>${won(m.price)}</b><button class="st-x" type="button" data-act="delMenu" data-i="${i}" aria-label="${esc(m.name)} 지우기">×</button></div>`).join('');
  const strengthRows=p.strengths.map((s,i)=>e&&e.i===i
    ?`<div class="st-line st-edit"><input id="strEdit" class="inp" value="${esc(s)}"><button class="st-mini" type="button" data-act="cancelEdit">취소</button><button class="st-mini dark" type="button" data-act="saveStr" data-i="${i}">저장</button></div>`
    :`<span class="st-chip on">${esc(s)}<button type="button" data-act="editStr" data-i="${i}" aria-label="고치기">${ic('edit',14)}</button><button type="button" data-act="delStr" data-i="${i}" aria-label="지우기">×</button></span>`).join('');
  return `<div class="store">
  <div class="st-intro">
    <div class="st-head">
      <div><h1>우리 가게</h1><p class="st-lead">글을 만들 때 필요한 가게 정보를 간단하게 알려주세요. 나중에 언제든 수정할 수 있어요.</p><p class="st-note">${esc(notice)}</p></div>
    </div>
    <div class="st-status">
      <div class="st-count ${r.missing.length?'warn':''}">필수정보 ${r.done}/${r.total}</div>
      <div class="st-progress" aria-hidden="true"><span style="width:${r.total?Math.round(r.done/r.total*100):0}%"></span></div>
      ${r.missing.length?`<div class="banner warn"><span>비어 있는 필수 정보: <b>${r.missing.map(x=>x.label).join(', ')}</b></span><button class="btn sm" data-act="openSetup">하나씩 채우기</button></div>`:''}
    </div>
  </div>
  <section class="st-card">
    <div class="st-cardhead"><div class="st-title"><div class="st-num">1</div><h2>기본 정보</h2><span class="st-req">필수</span></div></div>
    <div class="st-grid">
      <div class="st-field full"><label class="st-label" for="pIndustry">업종 <span>· 바꾸면 아래 항목이 바뀌어요</span></label><select id="pIndustry" class="inp" data-field="industry">${visibleIndustries().map(k=>`<option value="${k}" ${p.industry===k?'selected':''}>${IND[k].label} · ${IND[k].desc}</option>`).join('')}</select></div>
      <div class="st-field"><label class="st-label" for="pName">${nameLabel}</label><input id="pName" class="inp" data-field="name" value="${esc(p.name)}"></div>
      <div class="st-field"><label class="st-label" for="pArea">동네</label><input id="pArea" class="inp" data-field="area" value="${esc(p.area)}" placeholder="예) 성수동"></div>
      <div class="st-field full"><label class="st-label" for="pHours">${hoursLabel}</label><input id="pHours" class="inp" data-field="hours" value="${esc(p.hours)}" placeholder="${hoursPh}"></div>
    </div>
    <div class="st-label">글 말투</div>
    <div class="st-chips">${[['warm','다정하게'],['clean','깔끔하게'],['fun','유쾌하게']].map(([k,l])=>`<button class="st-chip${p.tone===k?' on':''}" type="button" aria-pressed="${p.tone===k}" data-act="tone" data-v="${k}">${l}</button>`).join('')}</div>
  </section>
  ${T?`<section class="st-card">
    <div class="st-cardhead"><div class="st-title"><div class="st-num">2</div><h2>가게 특징</h2><span class="st-req">필수</span></div></div>
    ${features}
  </section>
  <section class="st-card">
    <div class="st-cardhead"><div class="st-title"><div class="st-num">3</div><h2>${T.item==='메뉴'?'대표 메뉴와 가격':esc(T.item)+'과 가격'}</h2>${T.itemOptional?'<span class="st-opt">선택</span>':'<span class="st-req">필수</span>'}</div><button class="st-mini" type="button" data-act="menuPhoto">${ic('cam',14)}${esc(T.sheet)}으로 채우기</button></div>
    ${UI.photoBusy?uploadStatusHtml():''}
    ${UI.menuSource&&!UI.photoBusy?`<div class="upload-preview"><img src="${UI.menuSource.dataUrl}" alt="업로드한 ${esc(T.sheet)}" decoding="sync"></div>`:''}
    ${UI.menuBusy&&!UI.photoBusy?`<div class="upload-status" role="status"><div class="spinner"></div><b>${esc(T.sheet)} 사진을 읽고 있어요</b></div>`:''}
    ${UI.menuReview?`<div class="banner warn" style="flex-direction:column;align-items:stretch"><b>사진에서 읽은 내용이에요. 맞는 것만 체크해 주세요.</b>${UI.menuReview.map((m,i)=>`<label class="row small" style="gap:8px"><input type="checkbox" data-mr="${i}" ${m.ok?'checked':''}> ${esc(m.name)} · ${m.price?won(m.price):'가격 못 읽음'}</label>`).join('')}<div class="row"><button class="btn sm dark" data-act="menuApply">체크한 것 넣기</button><button class="btn sm ghost" data-act="menuCancel">취소</button></div></div>`:''}
    <div>${menuRows||`<p class="st-help">아직 없어요. ${esc(T.sheet)} 사진으로 채우거나 직접 추가하세요.</p>`}</div>
    <div class="st-menu">
      <label class="sr" for="mName">${esc(T.item)} 이름</label><input id="mName" class="inp" placeholder="${esc(T.itemPh)}">
      <label class="sr" for="mPrice">가격</label><input id="mPrice" class="inp" inputmode="numeric" placeholder="가격">
      <button class="st-mini" type="button" data-act="addMenu">추가</button>
    </div>
    <p class="st-help">${T.itemOptional?'가격을 공개하지 않으면 비워두세요.':'대표 항목 2~3개만 입력해도 충분해요.'}</p>
  </section>`:''}
  <section class="st-card">
    <div class="st-cardhead"><div class="st-title"><div class="st-num">4</div><h2>우리 가게 자랑</h2>${p.strengths.length?'':'<span class="st-req">필수</span>'}</div></div>
    <div class="st-chips">${strengthRows}</div>
    <div class="st-line"><label class="sr" for="strNew">새 장점</label><input id="strNew" class="inp" placeholder="손님이 이 가게를 고를 이유 한 가지"><button class="st-mini" type="button" data-act="addStr">추가</button></div>
    ${T?`<div class="st-label">예시를 누르면 추가돼요</div><div class="st-chips">${T.strengthsEx.map(x=>`<button class="st-chip" type="button" data-act="strEx" data-v="${esc(x)}">＋ ${esc(x)}</button>`).join('')}</div>`:''}
    <p class="st-help">글을 만들 때 자연스럽게 가게의 장점으로 활용해요.</p>
  </section>
  <details class="st-card st-fold">
    <summary><span>있으면 좋은 정보 <small>(선택)</small></span></summary>
    <div class="st-body st-grid">${extra.map(([k,l,ph])=>`<div class="st-field"><label class="st-label" for="x_${k}">${esc(l)}</label><input id="x_${k}" class="inp" data-extra="${k}" value="${esc((p.extra||{})[k]||'')}" placeholder="${esc(ph)}"></div>`).join('')||'<p class="st-help">이 업종에는 추가 항목이 없어요.</p>'}</div>
  </details>
  <details class="st-card st-fold">
    <summary><span>쓰지 말 표현 <small>(선택 · 글에서 빼요)</small></span></summary>
    <div class="st-body">
      <div class="st-chips">${p.banned.map((b,i)=>`<span class="st-chip on">${esc(b)}<button type="button" data-act="delBan" data-i="${i}" aria-label="${esc(b)} 빼기">×</button></span>`).join('')}</div>
      <div class="st-line"><label class="sr" for="banNew">추가할 표현</label><input id="banNew" class="inp" placeholder="예) 가성비 끝판왕"><button class="st-mini" type="button" data-act="addBan">추가</button></div>
    </div>
  </details>
  ${snsCard()}
  ${channelsCard()}
  <details class="st-card st-fold">
    <summary><span>가게 이야기 <small>오늘의 질문 답변</small></span></summary>
    <div class="st-body">${S.stories.length?S.stories.slice().reverse().map((s,ri)=>{const i=S.stories.length-1-ri;return `<div class="st-story"><b>Q. ${esc(s.q)}</b><span>${esc(s.a)}</span><button class="st-x" type="button" data-act="delStory" data-i="${i}" aria-label="지우기">×</button></div>`;}).join(''):'<p class="st-help">오늘 화면의 질문에 답해 보세요.</p>'}</div>
  </details>
  ${aiSettingsCard()}
  <div class="st-sticky"><span>필수 정보부터 저장하고, 선택 정보는 나중에 추가해도 됩니다.</span><button class="st-save" type="button" data-act="saveStore">저장하기</button></div>
  </div>`;
}
function snsCard(){
  const sns=S.profile.sns||(S.profile.sns=emptySns());
  return `<details class="st-card st-fold"><summary><span>SNS 주소 <small>선택 · 비우면 글에 넣지 않아요</small></span></summary>
    <div class="st-body st-grid">${SNS_FIELDS.map(x=>`<div class="st-field"><label class="st-label" for="sns_${x.k}">${x.label}</label><input id="sns_${x.k}" class="inp" data-sns="${x.k}" value="${esc(sns[x.k]||'')}" placeholder="${esc(x.ph)}" inputmode="url" autocomplete="url"></div>`).join('')}</div>
  </details>`;
}
function aiSettingsCard(){
  const status=UI.aiStatus,selected=UI.aiProvider||'off';
  const provider=status&&status.providers.find(p=>p.id===selected);
  const busy=UI.aiLoading||UI.aiTesting;
  return `<section class="card stack" aria-labelledby="aiSettingsTitle">
    <div class="row between"><h2 id="aiSettingsTitle">AI 글쓰기 연결</h2><span class="chip ${cap.sample?'good':'warn'}">${UI.aiLoading?'확인 중':cap.sample?'사용 준비됨':'예시 모드'}</span></div>
    <p class="small muted">글쓰기·수정·자료 분석에 사용할 AI를 선택해 주세요.</p>
    <label class="lbl" for="aiProvider">사용할 AI</label>
    <select id="aiProvider" class="inp" ${busy?'disabled':''}>
      <option value="off" ${selected==='off'?'selected':''}>AI 사용 안 함 · 예시 문구</option>
      ${['anthropic','openai'].map(id=>{const p=status&&status.providers.find(p=>p.id===id);return `<option value="${id}" ${selected===id?'selected':''}>${PROVIDER_LABELS[id]}${p&&p.configured?'':' · 설정 필요'}</option>`;}).join('')}
    </select>
    <p class="small muted">${provider&&provider.configured?'선택한 AI로 글을 만들 준비가 됐어요. 연결 확인으로 실제 응답을 확인할 수 있어요.':selected==='off'?'AI를 선택하면 연결된 모델로 글을 만들어요.':'아직 연결 설정이 완료되지 않았어요. 서비스 관리자에게 문의해 주세요.'}</p>
    ${UI.aiError?`<p class="small" role="alert">${esc(UI.aiError)}</p>`:''}
    ${UI.aiTestMessage?`<p class="small" role="status">${esc(UI.aiTestMessage)}</p>`:''}
    <div class="row"><button class="btn" data-act="refreshAi" ${busy?'disabled':''}>설정 새로고침</button><button class="btn primary" data-act="testAi" ${busy||!provider?.configured?'disabled':''}>${UI.aiTesting?'연결 확인 중…':'연결 확인'}</button></div>
    <p class="xs muted">연결 확인은 짧은 AI 요청 1회를 사용해요. AI 사용 중에는 입력한 가게 정보와 선택한 자료가 해당 AI에 전달돼요.</p>
  </section>`;
}
function applyAiProvider(provider){
  UI.aiProvider=provider;UI.aiError='';UI.aiTestMessage='';
  const configured=UI.aiStatus&&UI.aiStatus.providers.some(p=>p.id===provider&&p.configured);
  cap.sample=configured?createAiSample(provider):null;
  UI.sampleOff=!cap.sample;UI.sampleKnown=true;
}
function refreshAi(){
  if(aiRefreshPromise)return aiRefreshPromise;
  UI.aiLoading=true;render();
  aiRefreshPromise=(async()=>{
    try{UI.aiStatus=await getAiConfiguration();applyAiProvider(resolveAiProvider(UI.aiStatus));}
    catch(_){UI.aiError='AI 설정을 불러오지 못했어요. 잠시 후 새로고침해 주세요.';cap.sample=null;UI.sampleOff=true;UI.sampleKnown=true;}
    finally{UI.aiLoading=false;aiRefreshPromise=null;render();runQueue();}
  })();
  return aiRefreshPromise;
}
async function testAi(){
  if(!cap.sample)return;UI.aiTesting=true;UI.aiError='';UI.aiTestMessage='';render();
  try{await askJson('Return JSON only: {"connected":true}',{task:'connection',modelTier:'default'});UI.aiTestMessage=PROVIDER_LABELS[UI.aiProvider]+' 연결을 확인했어요.';}
  catch(e){UI.aiError=e&&e.message||'AI 연결을 확인하지 못했어요.';}
  finally{UI.aiTesting=false;render();}
}
function channelCredOf(id){return (UI.channelCreds&&UI.channelCreds[id])||null;}
function channelConnectLabel(id){return channelCredOf(id)?'설정':id==='place'?'설정':'연결';}
function channelAccountLine(id,fallback){
  if(OFFICIAL_PLATFORM[id])return '공식 계정 연결 · 비밀번호 입력 없이 게시';
  const saved=channelCredOf(id);
  if(saved) return `${saved.loginId} · 비밀번호 저장됨`;
  return fallback;
}
function channelCredButton(id){
  if(id==='blog'||id==='place') return '';
  return `<button class="st-mini" type="button" data-act="openChannelCred" data-v="${id}">${channelConnectLabel(id)}</button>`;
}
function channelLinked(id){return !!(channelCredOf(id)||S.conn[id]);}
function channelsCard(){
  const blog=CHMAP.blog;
  const accountLink=id=>channelLinked(id)?'':guideMini(id,'계정 만들기 ›');
  const blogUrl=esc((S.profile.sns||{}).blog||'');
  const rest=CH.filter(c=>c.id!=='blog').map(c=>{
    if(c.id==='place') return `<div class="st-ch"><i style="background:${c.color}">${c.mark}</i><div><b>플레이스 소식</b><span>스마트플레이스에서 블로그를 한 번 연결해 두면 소식에 떠요</span><button class="st-mini" type="button" data-act="v2Place">${S.conn.place?'연결해 두었어요':'연결해 두었어요 표시'}</button><a href="/guide/accounts/smartplace" style="color:var(--mj-teal);font-weight:700;text-decoration:none">연결 방법 보기</a></div></div>`;
    return `<div class="st-ch"><i style="background:${c.color}">${c.mark}</i><div><b>${esc(c.name)}</b><span>${esc(channelAccountLine(c.id,c.how))}</span>${accountLink(c.id)}</div><div class="st-chacts">${channelCredButton(c.id)}</div></div>`;
  }).join('');
  return `<details class="st-card st-fold"><summary><span>채널 연결 <small>블로그 주소 · SNS 계정</small></span></summary>
    <div class="st-body">
      <div class="st-channels"><div class="st-ch"><i style="background:${blog.color}">${blog.mark}</i><div><b>네이버 블로그</b><span>글을 복사해서 붙여 넣어요. 비밀번호는 받지 않아요.</span><label class="lbl" for="v1BlogUrl">블로그 주소</label><input id="v1BlogUrl" class="inp" data-sns="blog" value="${blogUrl}" placeholder="예) https://blog.naver.com/store" inputmode="url"></div></div>${rest}</div>
      <p class="st-help">인스타그램·스레드·페이스북·유튜브는 공식 로그인 화면에서 게시 권한을 허용해 연결해요. 네이버 블로그와 플레이스는 비밀번호를 받지 않아요. <a href="/guide/accounts" style="color:var(--mj-teal);font-weight:700;text-decoration:none">계정이 없나요? 만드는 방법 보기 →</a></p>

    </div>
  </details>`;
}
async function loadChannelCreds(){
  if(guestMode||exampleMode||!AUTH.user||!USE_RDS){UI.channelCreds={};return;}
  try{
    const {res,data}=await apiFetch('/api/channels/credentials');
    if(!res.ok||!data||!data.ok||!data.channels) return;
    UI.channelCreds=data.channels;
    let changed=false;
    Object.keys(data.channels).forEach(id=>{if(CHMAP[id]&&!S.conn[id]){S.conn[id]=true;changed=true;}});
    if(changed) persist();
  }catch(_){}
}
function openChannelCred(id){
  if(!CHMAP[id]||id==='blog'||id==='place') return;
  if(exampleMode){toast('예시 가게에는 채널 계정을 저장하지 않아요');return;}
  if(OFFICIAL_PLATFORM[id]){UI.channelCredId=id;UI.modal='channelCred';render();return;}
  if(!AUTH.user){toast('로그인하면 채널 아이디를 저장할 수 있어요');UI.view='login';UI.modal=null;render();return;}
  if(!USE_RDS){toast('서버 DB에 연결되면 채널 계정을 저장할 수 있어요');return;}
  UI.channelCredId=id;UI.channelCredErr='';UI.channelCredResetAsk=false;UI.modal='channelCred';render();
  setTimeout(()=>{const el=$('#chLogin');el&&el.focus();},0);
}
function channelCredModal(){
  const id=UI.channelCredId,ch=CHMAP[id];if(!ch)return '';
  if(OFFICIAL_PLATFORM[id])return `<div class="modal-bg" data-act="closeModal"><div class="modal prep-modal" role="dialog" aria-modal="true" aria-label="SNS 계정 연결" data-stop="1"><div class="row between"><h2>${esc(ch.name)} 연결</h2><button class="btn sm" data-act="closeModal">닫기</button></div><div id="official-account-panel"></div></div></div>`;
  const saved=channelCredOf(id);
  const err=UI.channelCredErr?`<p class="small" role="alert">${esc(UI.channelCredErr)}</p>`:'';
  const reset=saved?`<button class="btn" type="button" data-act="resetChannelCred">${UI.channelCredResetAsk?'정말 지울까요?':'초기화'}</button>`:'';
  return `<div class="modal-bg" data-act="closeModal"><div class="modal prep-modal" role="dialog" aria-modal="true" aria-labelledby="cch" data-stop="1"><div class="row between"><h2 id="cch">${esc(ch.name)} ${saved?'설정':'연결'}</h2><button class="btn sm ghost" type="button" data-act="closeModal" aria-label="닫기">${ic('x',18)}</button></div><p class="small muted">이 아이디와 비밀번호는 나중에 채널에 로그인해서 글을 올릴 때 써요. 비밀번호는 암호화해서 저장하고, 저장한 뒤에는 다시 보여주지 않아요.</p>${err}<div class="stack" style="gap:6px"><label class="lbl" for="chLogin">아이디</label><input id="chLogin" class="inp" name="channel-login" autocomplete="off" value="${esc(saved?saved.loginId:'')}" placeholder="채널 아이디"></div><div class="stack" style="gap:6px"><label class="lbl" for="chPass">비밀번호</label><input id="chPass" class="inp" type="password" name="channel-password" autocomplete="new-password" placeholder="${saved?'바꾸지 않으면 기존 비밀번호를 유지해요':'채널 비밀번호'}"></div><div class="row" style="justify-content:flex-end">${reset}<button class="btn" type="button" data-act="closeModal">취소</button><button class="btn primary" type="button" data-act="saveChannelCred">저장</button></div></div></div>`;
}

/* =========================================================
   화면: 새 글
   ========================================================= */
function newFlow(topic,matIds,kind){
  const chosen=shopHasIndustry()?S.profile.industry:'';
  const spec=IND[chosen];
  const lastAud=spec?(S.lastAud||[]).filter(a=>(spec.aud||[]).includes(a)):[];
  const h=spec?spec.postHour:[14,0];const rec=new Date();rec.setHours(h[0],h[1],0,0);if(rec.getTime()<Date.now()+10*60e3)rec.setDate(rec.getDate()+1);
  return {stage:'input',topic:topic||'',industry:chosen,kind:kind||null,note:'',mats:matIds||[],photo:null,photoMat:null,drafts:null,orig:null,tab:'blog',
    selected:UPLOAD_CH.filter(c=>S.conn[c]&&(exampleMode||useCreateV2()||c!=='blog')),whenMode:'rec',recAt:rec.getTime(),when:rec.getTime(),startedAt:null,busy:null,fellBack:false,aud:lastAud,why:[],whyDetail:''};
}
function coverMaterial(){
  if(exampleMode||S.coverOff) return null;
  const saved=S.coverPhoto&&M[S.coverPhoto];
  if(saved&&saved.src==='photo'&&saved.thumb&&!saved.archived&&!saved.excluded&&!saved.example) return saved;
  return Object.values(M).filter(x=>x.src==='photo'&&x.thumb&&!x.archived&&!x.excluded&&!x.example).sort((a,b)=>(b.at||0)-(a.at||0))[0]||null;
}
function applyCover(f){
  if(!f||exampleMode||S.coverOff) return f;
  if(f.photoMat&&M[f.photoMat]&&M[f.photoMat].thumb) return f;
  const m=coverMaterial();
  if(!m) return f;
  f.photoMat=m.id; f.photo=m.thumb;
  if(!f.mats.includes(m.id)) f.mats.unshift(m.id);
  if(S.coverPhoto!==m.id||S.coverOff){S.coverPhoto=m.id;S.coverOff=false;S.draftFlow=serializeFlow(f);persist();}
  return f;
}
function rememberCover(id){
  if(exampleMode||!id||!M[id]||M[id].src!=='photo'||!M[id].thumb) return;
  S.coverPhoto=id; S.coverOff=false;
  if(UI.flow) S.draftFlow=serializeFlow(UI.flow);
  persist();
}
function createFlow(topic,matIds,kind){
  const f=newFlow(topic,matIds,kind);
  if(!(matIds&&matIds.length)) applyCover(f);
  return f;
}
function resetCreateFlow(){
  cancelPhotoPreparation();
  generationGate.cancel();
  uploadVersion++;
  clearMediaStudio();
  UI.prepOpen=false;
  UI.moreQ=false;
  UI.v2Prep='photo';
  UI.v2Detail=false;
  UI.v2Note=false;
  UI.modal=null;
  UI.photoBusy='';
  S.coverPhoto=null;
  S.coverOff=true;
  S.lastAud=[];
  const f=newFlow('');
  f.aud=[];
  f.answers={};
  f.note='';
  f.topic='';
  f.why=[];
  f.whyDetail='';
  f.kind=null;
  f.mats=[];
  f.photo=null;
  f.photoMat=null;
  f.drafts=null;
  f.orig=null;
  f.preparation=null;
  f.prepQuestions=[];
  f.prepError='';
  f.prepAutoNote='';
  f.generateError='';
  f.promotionImages=null;
  f.createStep=1;
  f.stage='input';
  UI.flow=f;
  UI.view='create';
  S.draftFlow=null;
  persist(true);
  render();
  window.scrollTo(0,0);
}
function prepSteps(current){
  const items=['준비','글 생성','쇼츠 생성','올리기'];
  return `<div class="flow-stepper prep-steps" aria-label="진행 단계">${items.map((label,i)=>{
    const n=i+1;
    const state=n<current?'done':n===current?'on':'';
    return `${i?`<div class="flow-line prep-line"></div>`:''}<div class="flow-step prep-step ${state}"><span class="circle prep-dot">${n}</span><span>${label}</span></div>`;
  }).join('')}</div>`;
}
function flowCreateStep(f){
  return f&&(f.createStep===3||f.createStep===4)?f.createStep:2;
}
function useCreateV2(){return syncUiVersion();}
function paintSignupRules(){
  const pass=(($('#authPass')||{}).value)||'';
  const pass2=(($('#authPass2')||{}).value)||'';
  const len=$('#authRuleLen'); const same=$('#authRuleSame'); const go=$('#authSignupGo'); const terms=$('#authTerms');
  if(len){len.textContent=pass.length>=8?'8자 이상 · 맞아요':'8자 이상';len.classList.toggle('is-ok',pass.length>=8);}
  if(same){same.textContent=pass&&pass===pass2?'비밀번호 확인이 같아요':'비밀번호 확인이 같아야 해요';same.classList.toggle('is-ok',!!pass&&pass===pass2);}
  if(go) go.disabled=!(pass.length>=8&&pass===pass2&&terms&&terms.checked);
}
function rewriteCap(){return QUOTA&&QUOTA.editLimit?QUOTA.editLimit:3;}
function rewriteUsed(f,c){return f&&f.rewriteUsed&&f.rewriteUsed[c]||0;}
function markRewrite(f,c){f.rewriteUsed=f.rewriteUsed||{};f.rewriteUsed[c]=rewriteUsed(f,c)+1;}
function v2PostChannels(){return DRAFT_CH.filter(c=>c!=='shorts').map(id=>({id,name:CHMAP[id].name,title:!!CHMAP[id].title}));}
function v2SaveLabel(){
  if(exampleMode) return '';
  if(UI.v2Save==='error') return '저장하지 못했어요 · 다시 시도';
  if(UI.v2Save==='saving') return '저장 중';
  return '자동 저장됨';
}
function paintV2Save(text){
  const node=document.getElementById('mj-v2-save');
  const bar=document.getElementById('mj-v2-save-bar');
  if(node) node.textContent=text;
  if(bar) bar.textContent=text;
}
function v2QuotaNote(){
  if(exampleMode) return '예시 가게는 저장하지 않고, AI를 부르지 않아요.';
  if(freeMode) return FREE_QUOTA?`무료 사용 · 글 세트 ${FREE_QUOTA.used}/${FREE_QUOTA.limit}회 · 쇼츠 ${FREE_QUOTA.shortsUsed||0}/${FREE_QUOTA.shortsLimit||2}편`:'무료 사용';
  if(USE_RDS&&AUTH.user&&QUOTA) return formatMemberQuota(QUOTA);
  return '';
}
function v2ShortsScreen(){
  const preview=devV2State(location.search,location.hostname);
  if(!UI.v2ShortsUser&&preview==='shortsMaking') return 'making';
  if(!UI.v2ShortsUser&&preview==='shortsDone') return 'done';
  if(!UI.v2ShortsUser&&preview==='shortsFailed') return 'failed';
  if(!UI.v2ShortsUser&&preview==='promoImage') return 'image';
  return UI.v2Shorts||'type';
}
function viewV2Shorts(f){
  shortsStudioHtml({...promotionBrief(f,M,S.profile),storeInfo:profileText()});
  const snap=shortsStudioSnapshot();
  const photos=selectedPhotoMats(f);
  const promo=currentPromotionImages(f,promotionBrief(f,M,S.profile));
  const sampleCard=promo&&promo.mode==='ai'&&promo.cards&&promo.cards.find(card=>card.src);
  const brief=promotionBrief(f,M,S.profile);
  const sourcePhotos=brief.photos.map(p=>p.src);
  let screen=v2ShortsScreen();
  if(!exampleMode&&snap.busy) screen='making';
  else if(!exampleMode&&snap.error&&(UI.v2Shorts==='making'||UI.v2Shorts==='failed')) screen='failed';
  else if(!exampleMode&&snap.resultUrl&&(screen==='making'||screen==='done')) screen='done';
  const left=snap.shortsLeft;
  const allowance=exampleMode?'쇼츠 1편을 써요 · 남은 2편 → 1편':freeMode?(snap.guestNote||(left==null?'무료 쇼츠 횟수를 확인하고 있어요':`무료 쇼츠 2편 중 ${left}편 남았어요`)):left==null?'쇼츠 1편은 영상이 다 만들어진 뒤에 빠져요':`쇼츠 1편을 써요 · 남은 ${left}편 → ${Math.max(0,left-1)}편`;
  if(exampleMode&&screen==='making') armExampleShortsSteps(!!UI.v2ShortsUser);
  return createV2Shorts({
    screen, mode:snap.mode==='video'?'video':'narration', topic:f.topic||'', caption:(photos[0]&&photos[0].summary)||'',
    photo:(sampleCard&&sampleCard.src)||(photos[0]&&photos[0].thumb)||'', photoCount:sourcePhotos.length||photos.length, menuOpen:!!UI.v2Menu, example:!!exampleMode, note:v2QuotaNote(),
    allowance, style:snap.style||'menu', voice:snap.voice||'marin', music:snap.music||'bright', images:snap.images||'ai', provider:snap.provider||'openai',
    failedStage:exampleMode&&screen==='failed'?'샘플로 연 실패 화면이에요. 예시 가게에서는 이 상태가 생기지 않아요.':(snap.stage||snap.error||'쇼츠를 만들지 못했어요'),
    videoUrl:exampleMode?'':(snap.resultUrl||''), promoMode:promo&&promo.mode==='ai'?'ai':'original',
    originals:sourcePhotos.length?sourcePhotos:photos.map(m=>m.thumb).filter(Boolean), aiPhoto:(sampleCard&&sampleCard.src)||'', guestSignup:!!freeMode&&(FREE_QUOTA&&(FREE_QUOTA.shortsRemaining<=0||FREE_QUOTA.shortsDailyFull)),
    stage:exampleMode&&screen==='making'?(UI.v2ExampleStage||'대본을 쓰고 있어요'):exampleMode&&screen==='failed'?'장면':exampleMode?'':(snap.stage||''),
  });
}
function armExampleShortsSteps(finish){
  if(UI.v2ExampleArmed||UI.v2ExampleDone) return;
  UI.v2ExampleArmed=true;
  UI.v2ExampleFinish=!!finish;
  if(!UI.v2ExampleStage) UI.v2ExampleStage='대본을 쓰고 있어요';
  const stages=['대본을 쓰고 있어요','장면을 만들고 있어요','목소리를 넣고 있어요','영상 합성 중'];
  let index=Math.max(0,stages.indexOf(UI.v2ExampleStage));
  clearTimeout(UI.v2ShortsT);
  const tick=()=>{
    if(UI.v2Shorts!=='making'){UI.v2ExampleArmed=false;return;}
    index+=1;
    if(index>=stages.length){
      UI.v2ExampleStage='영상 합성 완료';
      UI.v2ExampleArmed=false;
      UI.v2ExampleDone=true;
      if(UI.v2ExampleFinish) UI.v2Shorts='done';
      render();
      return;
    }
    UI.v2ExampleStage=stages[index];
    render();
    UI.v2ShortsT=setTimeout(tick,500);
  };
  UI.v2ShortsT=setTimeout(tick,500);
}
function v2MediaLabel(f){
  const brief=promotionBrief(f,M,S.profile);
  const media=promotionPublishMedia(f,brief);
  const promo=currentPromotionImages(f,brief);
  if(promo&&promo.mode==='ai'&&media.photos.length) return 'AI 홍보 이미지 1장';
  return `사진 ${media.photos.length}장`;
}
function channelGate(id){
  if(!OFFICIAL_PLATFORM[id]) return (exampleMode||channelLinked(id))?'local':'connect';
  if(exampleMode||UI.v2Preview) return 'example';
  const info=UI.officialLinks&&UI.officialLinks[OFFICIAL_PLATFORM[id]];
  if(!info) return 'loading';
  if(info.error) return 'error';
  if(!info.configured) return 'preparing';
  if(!info.connected) return 'connect';
  return 'ready';
}
function instaNeedsMedia(f){
  const media=promotionPublishMedia(f,promotionBrief(f,M,S.profile));
  if(media.photos&&media.photos.length) return false;
  const mode=savedOfficialMode(f,'instagram');
  if(mode==='generated'&&completedShorts({...promotionBrief(f,M,S.profile),storeInfo:profileText()})) return false;
  const choice=f.officialMediaCache&&f.officialMediaCache.platforms&&f.officialMediaCache.platforms.instagram;
  if(mode==='file'&&choice&&choice.file) return false;
  return true;
}
function refreshOfficialLinks(){
  if(exampleMode||UI.v2Preview) return;
  const member=!freeMode&&!!AUTH.user;
  const account=member?AUTH.user.email:'guest';
  if(UI.officialLinkAccount===account&&(UI.officialLinks||UI.officialLinkPending)) return;
  UI.officialLinkPending=true;
  UI.officialLinkAccount=account;
  void officialLinkMap(member,account).then(links=>{
    UI.officialLinks=links;
    UI.officialLinkPending=false;
    if(UI.view==='create'&&UI.flow&&UI.flow.stage==='review'&&flowCreateStep(UI.flow)===4) render();
    if(UI.view==='store'&&UI.v2Panel==='channels') render();
  });
}
function v2DraftInProgress(){
  const f=UI.flow;
  if(!f||f.stage==='done') return false;
  if(f.stage==='gen'||f.stage==='review') return true;
  return !!(String(f.topic||'').trim()||(f.mats&&f.mats.length)||String(f.note||'').trim()||f.drafts);
}
function v2StepName(f){
  if(!f||f.stage==='input') return '1/4 기본 입력';
  if(f.stage==='gen') return '2/4 글 생성';
  const step=flowCreateStep(f);
  if(f.stage==='done'||step===4) return '4/4 올리기';
  if(step===3) return '3/4 쇼츠';
  return '2/4 글 생성';
}
function v2ResumeModal(){
  const f=UI.flow;
  const photo=f&&f.photoMat&&M[f.photoMat]&&M[f.photoMat].thumb||'';
  const line=v2ResumeSummary({title:String(f&&f.topic||'').trim(),step:v2StepName(f),photo});
  return `<div class="modal-bg" data-act="closeModal"><div class="modal prep-modal" role="dialog" aria-modal="true" aria-label="쓰던 글이 있어요" data-stop="1"><h2>쓰던 글이 있어요</h2>${line}<p class="small muted">이어서 쓰거나, 지금 글을 지우고 사진 고르기부터 다시 시작할 수 있어요.</p><div class="stack"><button class="btn primary" type="button" data-act="v2Resume" data-v="continue">이어서 쓰기</button><button class="btn" type="button" data-act="v2Resume" data-v="restart">새로 시작</button></div></div></div>`;
}
function ensureV2Blog(f){
  if(!useCreateV2()||!f||!f.selected) return;
  f.selected=f.selected.filter(id=>id!=='blog');
}
function shortsReady(f){
  if(exampleMode&&f&&f.shortsChosen) return true;
  if(completedShorts({...promotionBrief(f,M,S.profile),storeInfo:profileText()})) return true;
  const yt=f.officialMediaCache&&f.officialMediaCache.platforms&&f.officialMediaCache.platforms.youtube;
  return !!(yt&&yt.file);
}
function v2BlogSheet(f){
  const draft=f&&f.drafts&&f.drafts.blog||{};
  const photos=f?promotionPublishMedia(f,promotionBrief(f,M,S.profile)).photos.slice(0,4):[];
  return {id:'blog',name:'네이버 블로그',official:false,copy:true,title:draft.title||'',text:draft.body||'',photos,notice:'',posted:!!(f&&f.blogHandPosted)};
}
function v2PublishChannels(f){
  const limits={insta:2200,threads:500,facebook:5000,shorts:5000};
  const mediaLabel=v2MediaLabel(f);
  return CH.filter(c=>UPLOAD_CH.includes(c.id)).map(c=>{
    const official=!!OFFICIAL_PLATFORM[c.id];
    const draft=f.drafts[c.id]||{};
    const len=String(draft.body||'').length;
    const limit=limits[c.id];
    const mode=official?savedOfficialMode(f,OFFICIAL_PLATFORM[c.id]):'';
    let summary='공식 계정을 연결하고 게시할 수 있어요';
    if(c.id==='blog') return {id:c.id,name:c.name,on:false,enabled:false,summary:'복사해서 직접 올려요',warn:false,connectLabel:'',guideHref:'',manual:true};
    const hasShorts=c.id==='shorts'&&shortsReady(f);
    if(c.id==='shorts'){if(hasShorts) summary=exampleMode?(youtubeAnswered(f)?'완성된 쇼츠(예시) · 답함':'완성된 쇼츠(예시) · 답할 것 2개'):(youtubeAnswered(f)?'완성된 쇼츠 · 답함':'완성된 쇼츠 · 답할 것 2개');}
    else if(mode==='text') summary=`사진 없이 글만${limit?` · ${len}/${limit}자`:''}`;
    else if(mode==='generated') summary=`완성된 쇼츠${limit?` · ${len}/${limit}자`:''}`;
    else if(mode==='file') summary=`다른 MP4${limit?` · ${len}/${limit}자`:''}`;
    else summary=`${mediaLabel}${limit?` · ${len}/${limit}자`:''}`;
    const gate=channelGate(c.id);
    const row=v2ListChannel({id:c.id,selected:!!(f.selected&&f.selected.includes(c.id)),gate,needsMedia:c.id==='insta'&&(gate==='ready'||gate==='example'||gate==='local')&&instaNeedsMedia(f),blocked:c.id==='shorts'&&!hasShorts?'올릴 쇼츠가 없어요 · MP4 파일 고르기':'',summary});
    if(row.drop&&f.selected) f.selected=f.selected.filter(id=>id!==c.id);
    const guide=row.connectLabel&&official?GUIDE_FOR[c.id]||'':'';
    const answerWarn=row.summary.indexOf('답할')>=0;
    return {id:c.id,name:c.name,on:row.on,enabled:row.enabled,summary:row.summary,warn:answerWarn,connectLabel:row.connectLabel,guideHref:guide,manual:false,filePick:row.summary.indexOf('MP4 파일 고르기')>=0};
  });
}
function viewV2Done(f,preview){
  const ideas=curTopics().list.slice(0,3).map(t=>t.title||'').filter(Boolean);
  const selected=(preview?['insta','shorts','threads']:(f.selected||[])).filter(id=>id!=='blog'&&CHMAP[id]&&UPLOAD_CH.includes(id));
  const post=preview?null:[...S.posts].reverse().find(p=>p&&(p.flowBlog===f.startedAt||(p.channels||[]).some(c=>selected.includes(c))));
  const official=selected.map(id=>{
    const ch=CHMAP[id],st=post&&post.status&&post.status[id];
    const failed=!!(st&&(st.state==='wait'||st.state==='manual'));
    const sched=!!(st&&st.state==='sched');
    return {id,name:ch.name,mark:ch.mark,color:ch.color,status:failed?'failed':sched?'sched':'done',url:(st&&st.url)||''};
  });
  const blogPosted=!!(f&&f.blogHandPosted)||!!(post&&post.status&&post.status.blog&&post.status.blog.hand);
  const blog={id:'blog',name:CHMAP.blog.name,mark:CHMAP.blog.mark,color:CHMAP.blog.color,status:blogPosted?'copied':'copy'};
  const pending=CH.filter(c=>c.id!=='blog'&&UPLOAD_CH.includes(c.id)&&!selected.includes(c.id)&&!channelLinked(c.id)).map(c=>({id:c.id,name:c.name,mark:c.mark,color:c.color}));
  const sheet=UI.v2Sheet==='blog'?v2BlogSheet(f):null;
  return createV2Done({posted:[blog,...official],pending,ideas,menuOpen:!!UI.v2Menu,example:!!exampleMode||!!preview,sheet});
}
function viewV2Publish(f){
  if(!UI.v2ShortsUser&&devV2State(location.search,location.hostname)==='publishDone') return viewV2Done(f,true);
  ensureV2Blog(f);
  refreshOfficialLinks();
  const channels=v2PublishChannels(f);
  const sheetCh=channels.find(c=>c.id===UI.v2Sheet);
  const draft=sheetCh?(f.drafts&&f.drafts[sheetCh.id]||{}):null;
  const sheet=sheetCh?(sheetCh.id==='blog'?v2BlogSheet(f):{
    id:sheetCh.id, name:sheetCh.name, official:!!OFFICIAL_PLATFORM[sheetCh.id],
    title:(draft&&draft.title)||'', text:(draft&&draft.body)||'',
    photos:promotionPublishMedia(f,promotionBrief(f,M,S.profile)).photos.slice(0,4),
    notice:'',
  }):null;
  return createV2Publish({channels,menuOpen:!!UI.v2Menu,example:!!exampleMode,guest:!!freeMode,note:v2QuotaNote(),sheet});
}
function v2StepAllowance(){
  if(exampleMode) return '예시 가게는 샘플 글만 만들어요.';
  if(freeMode){const used=FREE_QUOTA?FREE_QUOTA.used:0,limit=FREE_QUOTA?FREE_QUOTA.limit:5;return `무료 ${used}/${limit}회`;}
  if(QUOTA&&QUOTA.createLimit){const left=Math.max(0,(QUOTA.createLimit||0)-(QUOTA.created||0));return `글 세트 1회를 써요 · 남은 ${left}회${left?` → ${Math.max(0,left-1)}회`:''}`;}
  return '글 세트 1회를 써요';
}
function viewV2Input(f){
  const photos=selectedPhotoMats(f);
  const ids=photos.map(m=>m.id);
  if(UI.v2Prep!=='photo'&&UI.v2Prep!=='idea') UI.v2Prep=(photos.length||String(f.topic||'').trim())?'idea':'photo';
  const tile=m=>({id:m.id,src:m.thumb,order:ids.indexOf(m.id)+1,face:!!(m.faces&&!m.faceApproved)});
  const recent=Object.values(M).filter(m=>m&&m.src==='photo'&&m.thumb&&m.status!=='error').sort((a,b)=>(b.at||0)-(a.at||0)).slice(0,9).map(tile);
  if(UI.v2Prep!=='idea') return createV2Photo({selected:photos.map((m,i)=>({id:m.id,src:m.thumb,order:i+1,face:!!(m.faces&&!m.faceApproved)})),recent,menuOpen:!!UI.v2Menu,guest:!!freeMode,note:v2QuotaNote()});
  const prep=currentPreparation(f),ind=flowIndustry(f),info=ind&&IND[ind];
  const suggested=(prep&&prep.topics)||(info?(info.topics||[]).map(t=>t.title):[]);
  let topic=String(f.topic||'').trim();
  if(!topic&&suggested[0]){topic=suggested[0];f.topic=topic;f.topicAuto=true;f.topicFrom=prep?'photo':'shop';}
  const others=suggested.filter(t=>t&&t!==topic);
  const frequent=curTopics().list.map(t=>t.title).filter(t=>t&&t!==topic&&!others.includes(t)).slice(0,6);
  const qs=flowQuestions(f);
  const questions=[0,1].map(i=>({q:qs[i]||'',a:(f.answers&&f.answers[i])||''})).filter(item=>item.q);
  const audiences=[...new Set([...(prep&&prep.audiences||AUD[ind]||[]),...(f.aud||[])])].map(label=>({label,on:(f.aud||[]).includes(label)}));
  const reasons=[...new Set([...(prep&&prep.reasons||WHY[ind]||[]),...(f.why||[])])].map(label=>({label,on:(f.why||[]).includes(label)}));
  const pm=M[f.photoMat];
  const gap=!freeMode&&!exampleMode&&missingInfo(false)[0];
  return createV2Idea({
    guest:!!freeMode, menuOpen:!!UI.v2Menu, detailOpen:!!UI.v2Detail, noteEdit:!!UI.v2Note,
    shopGap:gap?gap[0]:'', photo:(pm&&pm.thumb)||'', photoCount:photos.length, seen:(pm&&pm.summary)||'',
    topic, others, frequent, note:f.note||'',
    industries:freeMode?visibleIndustries().map(id=>({id,label:IND[id].label,on:ind===id})):[],
    questions, audiences, reasons, allowance:v2StepAllowance(),
  });
}
function viewCreate(){
  const f=UI.flow||(UI.flow=newFlow(''));
  if(f.stage==='input') return useCreateV2()?viewV2Input(f):createInput(f);
  if(f.stage==='gen'){
    if(useCreateV2()) return createV2Making({topic:f.topic||'',channels:v2PostChannels(),menuOpen:!!UI.v2Menu,note:v2QuotaNote()});
    return `<div class="create-flow">${prepSteps(2)}${createChrome('2. 글 생성','블로그와 SNS에 올릴 글을 만들고 있어요.')}<div class="mk-card"><div class="mk-body stack" style="align-items:center;text-align:center"><div class="spinner"></div><h2>${esc(f.genMsg||'사진과 기본 정보로 SNS를 만들고 있어요')}</h2><p class="muted small">${exampleMode?'예시 가게용 글을 준비하고 있어요. 잠시만 기다려 주세요.':`${guestMode?'사진과 직접 입력한 설명을 읽고':'사진 속 내용과 가게 정보를 함께 읽고'} 채널에 맞춰 써요. 보통 20~60초 걸려요.`}</p>${usedStrip(f,false)}<button class="btn" data-act="cancelGeneration">취소하고 사진 확인</button></div></div></div>`;
  }
  if(f.stage==='review'){
    const step=flowCreateStep(f);
    if(step===2&&f.tab==='shorts') f.tab='blog';
    if(step===3&&useCreateV2()) return viewV2Shorts(f);
    if(step===4&&useCreateV2()) return viewV2Publish(f);
    if(step===2&&useCreateV2()){
      const channels=v2PostChannels();
      const tab=channels.some(c=>c.id===f.tab)?f.tab:'blog';
      return createV2Review({
        channels, tab, drafts:f.drafts||{},
        photos:selectedPhotoMats(f).map(m=>m.thumb).filter(Boolean),
        materials:(f.mats||[]).map(id=>M[id]).filter(Boolean).map(m=>m.summary||m.kind||'자료'),
        rewriteLeft:Math.max(0,rewriteCap()-rewriteUsed(f,tab)),
        editing:!!UI.v2Edit, menuOpen:!!UI.v2Menu,
        saveLabel:v2SaveLabel(), saveFailed:UI.v2Save==='error', example:!!exampleMode, note:v2QuotaNote(),
      });
    }
    return `<div class="create-flow">${prepSteps(step)}${step===3?createShorts(f):step===4?createPublish(f):createPosts(f)}</div>`;
  }
  if(f.stage==='done'){
    if(useCreateV2()) return viewV2Done(f,false);
    const uploading=uploadInProgress(f);
    return `<div class="create-flow">${prepSteps(4)}${createChrome('4. 올리기',uploading?'선택한 채널에 순서대로 올리고 있어요.':'선택한 채널 처리가 끝났어요.')}${createDone(f)}</div>`;
  }
  return '';
}
function usedStrip(f,editable){
  const ms=f.mats.map(id=>M[id]).filter(Boolean);
  if(!ms.length)return `<p class="small muted">${editable?'이번 글에 쓸 자료가 없어요. 자료함에서 골라주세요.':''}</p>`;
  return `<div class="used">${ms.map(m=>`<div class="uchip">${matThumb(m)}<span>${esc(m.summary)}</span>${editable?`<button class="btn ghost" style="height:28px;width:28px;padding:0" data-act="unuse" data-v="${m.id}" aria-label="이번 글에서 빼기">${ic('x',14)}</button>`:''}</div>`).join('')}</div>`;
}
function missingInfo(skipShop){const r=reqStatus();const missing=r.missing.filter(x=>!(skipShop&&(x.label==='가게 이름'||x.label==='동네')));return missing.length?[[`필수 정보 ${missing.length}개가 비어 있어요: ${missing.map(x=>x.label).join(', ')}. 채우면 글이 정확해져요.`,'setup']]:[];}
function shopBasicsCard(){
  if(guestMode) return '';
  const p=S.profile||{};
  const needName=!fieldText(p.name);
  const needArea=!fieldText(p.area);
  if(!needName&&!needArea) return '';
  const note='글에 필요해요. 여기에 적으면 가게 정보에도 바로 저장돼요.';
  const ind=p.industry;
  const nameLabel=ind==='academy'?'학원 이름':ind==='hospital'?'병원 이름':'가게 이름';
  const heads=[];
  if(needName) heads.push(nameLabel);
  if(needArea) heads.push('동네');
  const nameField=needName?`<div class="prep-field"><label class="prep-label" for="fShopName">${nameLabel}</label><input id="fShopName" class="inp" data-field="name" value="${esc(p.name||'')}" placeholder="예) 온기카페" autocomplete="organization"></div>`:'';
  const areaField=needArea?`<div class="prep-field"><label class="prep-label" for="fShopArea">동네</label><input id="fShopArea" class="inp" data-field="area" value="${esc(p.area||'')}" placeholder="예) 성수동" autocomplete="address-level2"></div>`:'';
  return `<section class="card prep-card">
    <div><h2>${heads.join(' · ')}</h2><p class="prep-note">${note}</p></div>
    <div class="prep-shop">
      ${nameField}
      ${areaField}
    </div>
  </section>`;
}
const AUD=Object.fromEntries(Object.entries(IND).map(([k,v])=>[k,v.aud]));
const WHY=Object.fromEntries(Object.entries(IND).map(([k,v])=>[k,v.why]));
function photoTopic(pm){
  if(!pm) return '';
  const idea=String(pm.topicIdea||'').trim();
  if(idea) return idea;
  if(pm.menu&&pm.menu[0]) return pm.menu[0]+' 소개';
  const sum=String(pm.summary||'').trim().replace(/^후기:\s*/,'');
  if(sum&&!sum.startsWith('정리 전 자료')) return sum.length>24?sum.slice(0,24):sum;
  const tag=(pm.tags||[]).find(t=>t&&String(t).trim().length>=2);
  if(tag) return String(tag).trim()+' 소개';
  return '';
}
function shopHasIndustry(){
  const p=S.profile||{};
  const id=p.industry;
  if(!IND[id]) return false;
  if(p.industryPicked||S.setupDone) return true;
  return id!=='restaurant'&&!!(fieldText(p.name)||fieldText(p.area));
}
function openMemberCreate(){
  if(!UI.flow||UI.flow.stage==='done') UI.flow=createFlow();
  UI.view='create';
}
function flowIndustry(f){
  if(shopHasIndustry()){
    if(f) f.industry=S.profile.industry;
    return S.profile.industry;
  }
  const id=f&&f.industry;
  return IND[id]?id:'';
}
function shopTopic(industry){
  const ind=IND[industry]?industry:'';
  if(!ind) return '';
  const titled=(IND[ind].topics||[])[0];
  if(titled&&titled.title) return titled.title;
  return (WHY[ind]||[])[0]||'';
}
const WHY_DETAIL=['이번 주만','할인·혜택','신규 모집','특강 개설','레벨 테스트','신규 할인','이벤트','이번 주 빈 시간'];
const KIND_Q={메뉴:['이 메뉴는 언제부터, 왜 만들게 됐어요?','다른 곳과 다른 재료나 만드는 방법이 있나요?'],공간:['이 자리는 어떤 손님이 주로 앉나요?','이 공간에서 사장님이 가장 좋아하는 순간은요?'],과정:['이 과정은 얼마나 걸리고, 왜 직접 하세요?','손님이 모르는 이 과정의 비밀이 있나요?'],사람:['이 분은 어떤 일을 맡고 계세요?','손님들이 이 분을 좋아하는 이유는요?'],이벤트:['언제까지, 누구에게 어떤 혜택이에요?','이 이벤트를 하는 이유가 있나요?'],후기:['이 후기를 받았을 때 어떤 마음이었어요?','이 손님은 주로 무엇을 드세요?'],글:['이 내용 중 손님이 꼭 알았으면 하는 건요?','요즘 바뀐 점이 있나요?']};
function photoQuestions(pm){if(!pm)return [];if(pm.questions&&pm.questions.length)return pm.questions;if(pm.status==='pending')return [];return KIND_Q[pm.kind]||KIND_Q['메뉴'];}
function photoSourceModal(){
  return `<div class="modal-bg" data-act="closeModal"><div class="modal prep-modal" role="dialog" aria-modal="true" aria-labelledby="psh" data-stop="1">
    <h2 id="psh">사진을 어디에서 가져올까요?</h2>
    <p class="small muted">원하는 방법 하나를 선택하세요.</p>
    <button class="prep-source" type="button" data-act="photoShoot">지금 촬영하기</button>
    <button class="prep-source" type="button" data-act="photoAlbum">앨범·파일에서 선택</button>
    <button class="prep-source" type="button" data-act="photoLib">자료함에서 선택</button>
    <div class="row" style="justify-content:flex-end;margin-top:8px"><button class="btn" type="button" data-act="closeModal">닫기</button></div>
  </div></div>`;
}
function selectedPhotoMats(f){return [...new Set([f.photoMat,...f.mats].filter(Boolean))].map(id=>M[id]).filter(m=>m&&m.src==='photo'&&m.thumb).slice(0,MAX_PROMOTION_PHOTOS);}
function fieldText(value){return String(value||'').trim();}
function promotionBasicsReady(){return !!(fieldText(S.profile&&S.profile.name)&&fieldText(S.profile&&S.profile.area));}
function canGenerate(f){return !!fieldText(f.topic)||selectedPhotoMats(f).length>0;}
function generateLabel(f){return exampleMode?(fieldText(f.topic)||selectedPhotoMats(f).length?'예시 글로 보여주기':'사진을 올리거나 주제를 적어주세요'):selectedPhotoMats(f).length?(guestMode?'사진으로 SNS 만들기':'사진·기본 정보로 SNS 만들기'):fieldText(f.topic)?'AI로 채널별 글 만들기':'사진을 올리거나 주제를 적어주세요';}
function updateGenerateButton(){const f=UI.flow,b=$('[data-act="generate"]');if(!f||!b)return;b.disabled=!!UI.photoBusy||!canGenerate(f);b.textContent=f.stage==='input'?(UI.photoBusy?'사진 처리 중…':'다음: 글 생성 →'):generateLabel(f);}
function generateNotices(f){
  const faces=selectedPhotoMats(f).filter(m=>m.faces&&!m.faceApproved);
  return `${f.generateError?`<div class="banner warn" role="alert"><span>${esc(f.generateError)} 사진과 입력 내용은 그대로 있어요.</span>${!cap.sample?'<button class="btn sm" data-act="refreshAi">연결 다시 확인</button>':''}</div>`:''}
    ${faces.length?`<div class="banner warn"><span>선택한 사진 ${faces.length}장에 얼굴이 보여요. 사용 동의를 받은 경우에만 홍보에 넣어주세요.</span><button class="btn sm" data-act="approvePhotoFaces">사진 속 사람들의 동의를 받았어요</button></div>`:''}`;
}
function promotionSettings(f){
  const notices=generateNotices(f);
  if(guestMode)return notices;
  return `<section class="card stack">
    <h2>사진과 함께 사용할 기본 정보</h2>
    <p class="small muted">가게 이름과 동네만 있어도 시작할 수 있어요. 등록한 메뉴·가격·특징도 함께 참고하며, 비어 있는 정보는 넣지 않아요.</p>
    <div class="grid3"><label class="stack small" style="gap:4px">가게 이름<input class="inp" data-field="name" value="${esc(S.profile.name)}" placeholder="예) 온기카페"></label><label class="stack small" style="gap:4px">동네<input class="inp" data-field="area" value="${esc(S.profile.area)}" placeholder="예) 성수동"></label><label class="stack small" style="gap:4px">영업시간 (선택)<input class="inp" data-field="hours" value="${esc(S.profile.hours)}" placeholder="예) 매일 10:00–21:00"></label></div>
    ${notices}
  </section>`;
}
function ingredients(f){
  const pm=M[f.photoMat];const realPhoto=!!(f.photo&&(f.photoAck||!pm||pm.storePhoto!==false));
  const hasNote=!!(f.note||'').trim();
  const extra=f.mats.filter(id=>id!==f.photoMat&&M[id]).length;
  return [
    {ok:realPhoto,label:'직접 찍은 가게 사진',hint:'1번에서 찍거나 골라요'},
    {ok:hasNote,label:'추가 설명',hint:'꼭 넣고 싶은 말에 적어요'},
    {ok:(f.aud||[]).length>0&&((f.why||[]).length>0||(f.note||'').trim().length>0),label:'누구에게 · 왜 지금',hint:'버튼 두 번이면 돼요'},
    {ok:extra>0||S.stories.length>0,label:'함께 넣을 자료',hint:'후기·메뉴판이 있으면 더 좋아요'}
  ];
}
function paintSoon(){return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));}
function devWithoutAi(){return !!import.meta.env.DEV&&import.meta.env.MODE!=='test'&&!cap.sample;}
function uploadStatusHtml(){
  const msg=esc(UI.photoBusy||'사진을 올리고 있어요');
  return `<div class="upload-status" role="status"><div class="spinner"></div><b>${msg}</b></div>`;
}
function photoBusyLayer(){
  let el=document.getElementById('photoBusyLayer');
  if(el){const old=el.querySelector('p');if(old)old.remove();return el;}
  el=document.createElement('div');
  el.id='photoBusyLayer';
  el.className='photo-busy-layer';
  el.setAttribute('role','status');
  el.setAttribute('aria-live','assertive');
  el.innerHTML='<div class="photo-busy-card"><div class="spinner"></div><b></b></div>';
  document.body.appendChild(el);
  return el;
}
function showUpload(msg){
  UI.photoBusy=msg||'사진을 올리고 있어요';
  const el=photoBusyLayer();
  el.querySelector('b').textContent=UI.photoBusy;
  el.style.cssText='position:fixed;inset:0;z-index:10000;display:grid;place-items:center;background:rgba(8,14,18,.62);padding:24px;';
  const card=el.querySelector('.photo-busy-card');
  card.style.cssText='display:flex;flex-direction:column;align-items:center;gap:16px;width:min(440px,calc(100% - 32px));padding:36px 28px;border-radius:20px;background:#fff;color:#142028;text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.28);';
  card.querySelector('b').style.cssText='font-size:26px;font-weight:800;letter-spacing:-0.03em;line-height:1.35;';
  document.querySelectorAll('.upload-status b').forEach(node=>{node.textContent=UI.photoBusy;});
  const zone=document.querySelector('.prep-upload');
  if(zone)zone.outerHTML=uploadStatusHtml();
  const lib=document.querySelector('.libp-box');
  if(lib&&!lib.querySelector('.upload-status'))lib.insertAdjacentHTML('afterbegin',uploadStatusHtml());
  void el.offsetWidth;
}
function hideUpload(){
  UI.photoBusy='';
  const el=document.getElementById('photoBusyLayer');
  if(el)el.style.display='none';
}
async function flushUploadPaint(){
  if(import.meta.env.MODE==='test')return;
  await new Promise(resolve=>setTimeout(resolve,0));
  await paintSoon();
  await new Promise(resolve=>setTimeout(resolve,32));
}
let photoHold=0;
function openPicker(input){
  if(!input)return;
  if(input.id==='fileLib')input.multiple=true;
  showUpload('사진을 올리고 있어요');
  let picked=false;
  const cleanup=()=>{
    input.removeEventListener('cancel', onCancel);
    input.removeEventListener('change', onChange);
  };
  const dismiss=()=>{
    if(picked||photoHold)return;
    cleanup();
    hideUpload();
    render();
  };
  const onChange=()=>{picked=true;cleanup();};
  const onCancel=()=>dismiss();
  input.addEventListener('cancel', onCancel);
  input.addEventListener('change', onChange);
  input.click();
}
function whenShown(img){
  return new Promise(resolve=>{
    if(img.complete&&img.naturalWidth>0){resolve();return;}
    let settled=false;
    const done=()=>{if(settled)return;settled=true;resolve();};
    const timer=setTimeout(done,30000);
    const fin=()=>{clearTimeout(timer);done();};
    img.addEventListener('load',fin,{once:true});
    img.addEventListener('error',fin,{once:true});
    if(typeof img.decode==='function')img.decode().then(fin).catch(()=>{});
  });
}
function mountCover(){
  if(UI.view!=='create'||UI.flow?.stage!=='input')return;
  const id=UI.flow.photoMat;
  const src=id&&coverCanvas.get(id);
  const slot=document.getElementById('coverSlot');
  if(!src||!slot)return;
  const view=document.createElement('canvas');
  view.width=src.width; view.height=src.height;
  view.className='cover-bmp';
  view.setAttribute('aria-label','대표 사진');
  view.getContext('2d').drawImage(src,0,0);
  slot.replaceChildren(view);
}
async function waitCoverPainted(){
  if(import.meta.env.MODE==='test')return;
  mountCover();
  const canvas=document.querySelector('#coverSlot canvas');
  if(canvas&&canvas.width>0&&canvas.getBoundingClientRect().height>8){await paintSoon();return;}
  const img=document.querySelector('.prep .photo img[data-cover]');
  if(img){if(typeof img.decode==='function'){try{await img.decode();}catch(_){}}else await whenShown(img);}
  await paintSoon();
}
async function revealUploaded(srcs, ids){
  if(import.meta.env.MODE==='test')return;
  const wantSrc=(srcs||[]).filter(Boolean);
  const wantId=new Set((ids||[]).filter(Boolean));
  if(!wantSrc.length&&!wantId.size){await paintSoon();return;}
  const deadline=Date.now()+30000;
  while(Date.now()<deadline){
    const imgs=[...document.querySelectorAll('#main img, #modal img')].filter(img=>{
      if(wantId.size&&wantId.has(img.dataset.mid))return true;
      const raw=img.getAttribute('src')||'';
      return wantSrc.includes(raw)||wantSrc.includes(img.src);
    });
    if(imgs.length&&imgs.every(img=>img.complete&&img.naturalWidth>0)){await paintSoon();return;}
    if(imgs.length)await whenShown(imgs.find(img=>!(img.complete&&img.naturalWidth>0))||imgs[0]);
    else await new Promise(resolve=>setTimeout(resolve,50));
  }
}
function preparationPhotoKey(f){return selectedPhotoMats(f).map(m=>m.id).join('|');}
function currentPreparation(f){return f.prepPhotoKey===preparationPhotoKey(f)&&f.prepIndustry===flowIndustry(f)?f.preparation:null;}
function flowQuestions(f){return f.prepQuestions?.length?f.prepQuestions:photoQuestions(M[f.photoMat]);}
function cancelPhotoPreparation(){preparationGate.cancel();if(UI.flow)UI.flow.preparing=false;}
function clearPhotoPreparation(f){
  if(f.topicAuto&&f.topicFrom==='photo'){f.topic='';f.topicAuto=false;}
  if(f.note===f.prepAutoNote)f.note='';
  f.preparation=null;f.prepError='';f.prepAutoNote='';
  if(!Object.values(f.answers||{}).some(a=>String(a).trim()))f.prepQuestions=[];
}
function renderPreparation(){
  const active=document.activeElement,id=active?.id,start=active?.selectionStart,end=active?.selectionEnd;
  render();
  if(id&&['fTopic','fNote','pq0','pq1','fWhyD'].includes(id)){
    const next=document.getElementById(id);next?.focus();if(next&&start!=null)try{next.setSelectionRange(start,end);}catch(_){}
  }
}
async function preparePhoto(f=UI.flow,force=false){
  if(!f||UI.view!=='create'||f.stage!=='input')return;
  const photos=selectedPhotoMats(f);if(!photos.length)return;
  if(exampleMode){
    if(!force&&currentPreparation(f))return;
    const result=examplePhotoPreparation(photos[0]);
    f.prepQuestions=result.questions.slice();
    f.preparation=result;f.prepPhotoKey=preparationPhotoKey(f);f.prepIndustry=flowIndustry(f);f.prepError='';f.preparing=false;
    applyPreparationText(f,result,{topic:f.prepEdits?.topic||0,note:f.prepEdits?.note||0});
    renderPreparation();
    return;
  }
  if(!force&&currentPreparation(f))return;
  cancelPhotoPreparation();
  const job=preparationGate.start(),photoKey=preparationPhotoKey(f),industry=flowIndustry(f),state=S,account=AUTH.user?.id;
  const edits={topic:f.prepEdits?.topic||0,note:f.prepEdits?.note||0};
  const current=()=>preparationGate.isCurrent(job)&&UI.flow===f&&UI.view==='create'&&f.stage==='input'&&S===state&&AUTH.user?.id===account&&photoKey===preparationPhotoKey(f)&&industry===flowIndustry(f);
  f.preparing=true;f.prepError='';renderPreparation();
  try{
    if(UI.aiLoading)await refreshAi();
    if(!current())return;
    if(!cap.sample&&UI.aiStatus)applyAiProvider(resolveAiProvider(UI.aiStatus,null));
    if(!cap.sample)throw new Error('AI 연결을 확인한 뒤 사진 분석을 다시 눌러주세요. 직접 입력해도 돼요.');
    const prompt=buildPhotoPreparationPrompt({storeInfo:profileText(),industry:IND[industry]?.label||'',topic:f.topic||'',note:f.note||'',photoCount:photos.length});
    const images=await Promise.all(photos.map(m=>photoBlob(m.thumb)));
    if(!current())return;
    const result=await cap.sample.json(prompt,{task:'photoPreparation',modelTier:'default',images,signal:job.signal});
    if(!current())return;
    syncInputs();
    result.photos.forEach(info=>{
      const m=photos[info.index];if(!m)return;
      Object.assign(m,{summary:info.summary,kind:info.kind,storePhoto:info.storePhoto,faces:info.faces,menu:info.menu.filter(n=>S.profile.menu.some(x=>x.name===n)),status:'ready',analysisOwner:null});
      if(m.faces&&!m.faceApproved){m.excluded=true;addInbox({type:'face',mat:m.id});}
      saveMat(m);
    });
    if(!Object.values(f.answers||{}).some(a=>String(a).trim()))f.prepQuestions=result.questions;
    f.preparation=result;f.prepPhotoKey=photoKey;f.prepIndustry=industry;
    applyPreparationText(f,result,edits);
    persistFlow();
  }catch(e){if(current())f.prepError=e?.message||'사진 분석을 완료하지 못했어요. 다시 눌러주세요.';}
  finally{if(preparationGate.isCurrent(job)){f.preparing=false;preparationGate.finish(job);if(UI.flow===f&&UI.view==='create'&&f.stage==='input')renderPreparation();}}
}
function createInput(f){
  const shopCard=shopBasicsCard();
  const photos=selectedPhotoMats(f),full=photos.length>=MAX_PROMOTION_PHOTOS;
  const ph=f.photo,pm=M[f.photoMat],miss=freeMode?[]:missingInfo(!!shopCard),pending=f.preparing||(pm&&pm.status==='pending'&&!pm.analysisOwner);
  const notStore=pm&&pm.storePhoto===false&&!f.photoAck;
  const photoOk=!!(ph&&!notStore);
  const topicOk=!!(f.topic||'').trim();
  const qs=flowQuestions(f);f.answers=f.answers||{};
  const photoIds=new Set(photos.map(m=>m.id));
  const extra=f.mats.filter(id=>!photoIds.has(id)).map(id=>M[id]).filter(Boolean);
  const ind=flowIndustry(f);
  const askInd=guestMode||!shopHasIndustry();
  const askShop=!guestMode&&(askInd||!promotionBasicsReady());
  const indInfo=ind?IND[ind]:null;
  const prep=currentPreparation(f);
  const topics=prep?.topics||(indInfo?(indInfo.topics||[]).map(t=>t.title):[]);
  const audiences=[...new Set([...(prep?.audiences||(AUD[ind]||[])),...(f.aud||[])])];
  const reasons=[...new Set([...(prep?.reasons||(WHY[ind]||[])),...(f.why||[])])];
  const moreOpen=!!(UI.prepOpen||(f.answers[0]||'').trim()||(f.answers[1]||'').trim()||(f.aud||[]).length||(f.why||[]).length||(f.note||'').trim()||extra.length);
  const showQ2=!!(prep||UI.moreQ||(f.answers[1]||'').trim());
  const q0=qs[0]||'이 사진에서 손님이 알았으면 하는 점은요?';
  const q1=qs[1]||'';
  return `<div class="create-flow prep">
  ${prepSteps(1)}
  <div class="backtop">새 글 만들기</div>
  <h1>1. 준비</h1>
  <p class="lead">${askShop?'가게 이름과 동네를 채우고 사진을 올려주세요. 사진을 보고 주제와 설명을 제안해 드려요.':'이번 글에 사용할 사진과 내용을 확인하세요. 맞으면 다음 단계로 넘어가면 됩니다.'}</p>
  <div class="page-toolbar"><button class="reset-btn" type="button" data-act="resetCreate">↻ 처음부터 다시하기</button></div>
  <div class="create-inputs">
  ${miss.map(([t])=>`<div class="banner warn"><span>${t}</span><button class="btn sm" data-act="openSetup">채우러 가기</button></div>`).join('')}
  ${shopCard}
  <section class="card prep-card">
    <div class="prep-head"><div class="prep-num">1</div><div><h2>대표 사진을 선택해 주세요 <span class="prep-photo-count">${photos.length}/${MAX_PROMOTION_PHOTOS}장</span></h2><div class="prep-desc">최대 ${MAX_PROMOTION_PHOTOS}장까지 함께 사용할 수 있어요. 첫 번째 사진이 대표로 표시돼요.</div></div></div>
    ${photos.length?`<div class="prep-photos" aria-label="선택한 대표 사진">${photos.map((m,i)=>`<div class="prep-photo-item" data-photo-id="${m.id}">
        <div class="photo"${i===0&&coverCanvas.has(m.id)?' id="coverSlot"':''}>${i===0&&coverCanvas.has(m.id)?'':`<img src="${esc(m.thumb)}" alt="${i===0?'대표 사진':`대표 사진 ${i+1}`}" ${i===0?'data-cover="1" decoding="sync"':''}>`}</div>
        <span class="prep-photo-label">${i===0?'1 · 대표':i+1}</span><button class="prep-photo-remove" type="button" data-act="unuse" data-v="${m.id}" aria-label="사진 ${i+1} 선택 해제">${ic('x',18)}</button>
      </div>`).join('')}</div>
      ${pending?`<div class="row small" role="status"><span class="spinner s"></span>사진을 읽는 중이에요.</div>`:''}
      ${pm&&pm.summary&&!pending?`<p class="prep-desc">찍힌 것: ${esc(pm.summary)}</p>`:''}
      <div class="prep-row"><button class="btn" type="button" data-act="openPhotoSrc" ${full?'disabled':''}>${full?`사진 ${MAX_PROMOTION_PHOTOS}장 선택 완료`:'사진 추가'}</button><button class="btn" type="button" data-act="openPicker">자료함에서 선택</button></div>`
      :UI.photoBusy?uploadStatusHtml():`<div class="prep-upload">
        <div class="prep-plus">+</div><strong>사진을 추가해 주세요</strong>
        <p>직접 촬영하거나 가지고 있는 사진을 최대 ${MAX_PROMOTION_PHOTOS}장 선택할 수 있어요.</p>
        <div class="prep-row"><button class="btn primary" type="button" data-act="openPhotoSrc">사진 추가</button><button class="btn" type="button" data-act="openPicker">자료함에서 선택</button></div>
      </div>`}
    ${notStore?`<div class="banner warn" style="margin-top:12px"><span>가게 사진이 아니라 화면 캡처나 문서로 보여요. 메뉴·매장·만드는 모습을 찍은 사진이 좋아요.</span><button class="btn sm" data-act="ackPhoto">그래도 이 사진 쓰기</button></div>`:''}
  </section>
  <section class="card prep-card">
    <div class="prep-head"><div class="prep-num">2</div><div><h2>어떤 이야기를 올릴까요?</h2><div class="prep-desc">${prep?'사진을 보고 제안한 주제예요. 골라 쓰거나 직접 고쳐 보세요.':indInfo?esc(indInfo.label)+'에 맞는 주제를 고르거나 직접 적어 보세요.':'사진을 올리면 주제와 누구에게, 왜 지금을 함께 추천해요.'}</div></div></div>
    ${askInd?`<div class="prep-field"><div class="prep-label">업종</div><p class="prep-desc">고르면 주제, 누구에게, 왜 지금이 바뀌어요.</p><div class="prep-chips">${visibleIndustries().map(k=>`<button class="prep-chip ${ind===k?'selected':''}" type="button" aria-pressed="${ind===k}" data-act="setFlowInd" data-v="${k}">${esc(IND[k].label)}</button>`).join('')}</div></div>`:''}
    <div class="prep-field"><label class="prep-label" for="fTopic">주제</label>
    <input id="fTopic" class="inp prep-topic" value="${esc(f.topic)}" placeholder="${pending?'사진을 보고 주제를 제안하는 중이에요':esc(indInfo?(indInfo.topics[0]||{}).title||'':'사진을 올리거나 주제를 적어주세요')}"></div>
    ${topics.length?`<div class="prep-field"><div class="prep-label">자주 쓰는 주제${prep?' <span class="prep-desc">· 사진 맞춤 추천</span>':''}</div><div class="prep-chips">${topics.map(a=>`<button class="prep-chip ${f.topic===a?'selected':''}" type="button" data-act="setTopic" data-v="${esc(a)}">${esc(a)}</button>`).join('')}</div></div>`:''}
    ${f.preparing?'<p class="prep-desc" role="status">사진에서 주제·설명·추가 질문을 준비하고 있어요. 먼저 입력해도 괜찮아요.</p>':''}
    ${f.prepError?`<div class="banner warn" role="alert" data-prep-error><span>${esc(f.prepError)}</span><button class="btn sm" data-act="retryPhotoPreparation">사진 분석 다시 시도</button></div>`:''}
    <div class="prep-hint"><span>${f.topicAuto?(f.topicFrom==='shop'&&indInfo?esc(indInfo.label)+'에 맞춰 제안한 주제예요. 바꿔도 돼요.':'사진을 보고 제안한 주제예요. 바꿔도 돼요.'):(askInd&&!ind?'업종을 고르면 주제를 추천받을 수 있어요.':'사진을 보고 주제를 추천받을 수도 있어요.')}</span><button class="prep-link" type="button" data-act="suggestTopic" ${f.preparing?'disabled':''}>${prep?'사진으로 다시 추천':'주제 추천받기'}</button></div>
    ${guestMode?`<div class="prep-field"><label class="prep-label" for="fNote">이 사진 설명</label><textarea id="fNote" class="inp" rows="3" placeholder="오늘 준비한 음료를 소개해요">${esc(f.note||'')}</textarea></div>`:''}
  </section>
  ${guestMode&&!prep?'':`<details class="card prep-card prep-optional" id="prepMore" ${moreOpen?'open':''}>
    <summary>더 알려주기 <span class="prep-desc">(선택)</span></summary>
    <div class="prep-optional-body">
      ${guestMode?'':`<div class="prep-field"><label class="prep-label" for="fNote">사진 설명 초안</label><textarea id="fNote" class="inp" rows="3" placeholder="사진을 올리면 보이는 내용을 바탕으로 초안을 채워드려요.">${esc(f.note||'')}</textarea></div>`}
      ${prep?'<p class="prep-desc">사진을 보고 준비한 제안이에요. 대상과 홍보 이유를 고르고, 더 보탤 사실이 있다면 아래 질문에 답해 주세요.</p>':''}
      <div class="prep-field"><label class="prep-label" for="pq0">${esc(q0)}</label>
      <div class="row" style="flex-wrap:nowrap"><input id="pq0" class="inp" data-pq="0" value="${esc(f.answers[0]||'')}" placeholder="짧게, 말하듯">${cap.dict?`<button class="btn mic ${dictTarget==='pq0'?'on':''}" data-act="dict" data-t="pq0" aria-label="말로 답하기">${ic('mic',18)}</button>`:''}</div></div>
      ${q1&&showQ2?`<div class="prep-field"><label class="prep-label" for="pq1">${esc(q1)}</label><input id="pq1" class="inp" data-pq="1" value="${esc(f.answers[1]||'')}" placeholder="없어도 돼요"></div>`:q1?`<button class="prep-link" type="button" data-act="moreQ">질문 하나 더</button>`:''}
      ${audiences.length||reasons.length?`<div class="prep-field"><div class="prep-label">누구에게</div>
      <div class="prep-chips">${audiences.map(a=>`<button class="prep-chip ${(f.aud||[]).includes(a)?'selected':''}" type="button" aria-pressed="${(f.aud||[]).includes(a)}" data-act="tglAud" data-v="${esc(a)}">${esc(a)}</button>`).join('')}</div></div>
      <div class="prep-field"><div class="prep-label">왜 지금</div>
      <div class="prep-chips">${reasons.map(a=>`<button class="prep-chip ${(f.why||[]).includes(a)?'selected':''}" type="button" aria-pressed="${(f.why||[]).includes(a)}" data-act="tglWhy" data-v="${esc(a)}">${esc(a)}</button>`).join('')}</div></div>`:`<p class="prep-desc">업종을 고르면 누구에게, 왜 지금을 그 업종에 맞게 보여드려요.</p>`}
      ${(f.why||[]).some(w=>WHY_DETAIL.includes(w))?`<label class="sr" for="fWhyD">기간·혜택 내용</label><input id="fWhyD" class="inp" value="${esc(f.whyDetail)}" placeholder="11/24까지 2잔 주문 시 1천원 할인">`:''}
      <div class="prep-field"><div class="prep-label">참고자료</div>
      <p class="prep-desc">메뉴판, 이전 사진, 손님 후기처럼 글에 참고할 자료가 있다면 추가하세요.</p>
      ${extra.length?`<div class="stack" style="gap:8px;margin-top:10px">${extra.map(m=>`<div class="row" style="flex-wrap:nowrap"><span class="small" style="flex:1">${esc(m.summary)}</span><button class="btn ghost" style="height:32px;width:32px;padding:0" data-act="unuse" data-v="${m.id}" aria-label="빼기">${ic('x',16)}</button></div>`).join('')}</div>`:''}
      <div><button class="btn" type="button" data-act="openPicker">+ 자료 선택</button></div></div>
    </div>
  </details>`}
  <div class="prep-foot">
    <div class="prep-status"><span class="${photoOk?'ok':''}">${photoOk?'✓':'○'} 사진 선택</span><span id="stTopic" class="${topicOk?'ok':''}">${topicOk?'✓':'○'} 주제 입력</span><span>○ 더 알려주기는 선택사항</span></div>
    ${quotaLine()}
    ${generateNotices(f)}
  </div>
  </div>
  <div class="navbar prepare-navbar"><button class="btn" type="button" data-act="nav" data-v="home">취소</button><div class="right"><button class="btn next" type="button" data-act="generate" ${UI.photoBusy||!canGenerate(f)?'disabled':''}>${UI.photoBusy?'사진 처리 중…':'다음: 글 생성 →'}</button></div></div>
  </div>`;
}
function aiConnected(){return !!cap.sample;}
function promotionContext(f){
  const brief=promotionBrief(f,M,S.profile),key=promotionImageKey(brief),accountId=!guestMode&&!exampleMode&&AUTH.user?AUTH.user.id:null;
  const accountMode=guestMode?'guest':exampleMode?'example':'member';
  return {flow:f,brief,accountId,example:exampleMode,auto:!f.fellBack,persist:()=>persistFlow(true),isCurrent:()=>UI.flow===f&&UI.view==='create'&&f.stage==='review'&&(guestMode?'guest':exampleMode?'example':'member')===accountMode&&(!guestMode&&!exampleMode&&AUTH.user?AUTH.user.id:null)===accountId&&promotionImageKey(promotionBrief(f,M,S.profile))===key};
}
function createChrome(title,lead,back){
  return `<div class="backtop">${back||'콘텐츠 만들기'}</div><h1>${title}</h1><p class="lead">${lead}</p><div class="page-toolbar"><button class="reset-btn" type="button" data-act="resetCreate">↻ 처음부터 다시하기</button></div>`;
}
function createBanners(f){
  const quality=f.fellBack?[]:photoDraftQuality(f.drafts);
  const basis=guestMode?'직접 입력한 설명':'가게 기본 정보';
  return `${exampleMode&&f.fellBack?`<div class="banner info"><span>예시 가게용으로 미리 만든 글이에요.</span></div>`:f.fellBack?`<div class="banner warn"><span>AI에 연결되지 않아 테스트 문구로 준비했어요. 연결되면 같은 버튼으로 다시 만들 수 있어요.</span></div>`:`<div class="banner good"><span><b>AI가 채널별 글을 만들었어요.</b> 사진 ${f.analyzedPhotos||0}장과 ${basis}${eulReul(basis)} 함께 사용했어요.</span></div>`}
  ${f.autoNote?`<div class="banner good"><span>${ic('check',16)} ${esc(f.autoNote)} 그대로 올려도 돼요.</span></div>`:''}
  ${quality.length?`<details class="banner warn"><summary>게시 전 문구 확인 ${quality.length}개</summary><ul>${quality.map(q=>`<li>${esc(q)}</li>`).join('')}</ul><p class="small">아래 해당 채널에서 직접 고치거나 ‘더 짧게’ 등을 눌러 다듬을 수 있어요.</p></details>`:''}`;
}
function createPosts(f){
  const POST_CH=DRAFT_CH.filter(c=>c!=='shorts');
  if(!POST_CH.includes(f.tab)) f.tab='blog';
  const c=f.tab,ch=CHMAP[c],d=f.drafts[c]||{body:''};
  return `${createChrome('2. 글 생성','블로그와 SNS에 올릴 글을 확인하고 필요한 부분만 고치세요.')}
  ${createBanners(f)}
  <div class="mk-card">
    <div class="mk-head"><span class="num">1</span><h2>글 내용 확인</h2><small>직접 수정 가능</small></div>
    <div class="mk-body">
      <div class="guide">올릴 곳을 하나씩 눌러 글을 확인하세요. 필요한 부분만 고치고 저장하면 됩니다.</div>
      <div class="post-tabs" role="tablist">${POST_CH.map(x=>`<button class="post-tab ${f.tab===x?'on':''}" role="tab" aria-selected="${f.tab===x}" data-act="tab" data-v="${x}">${CHMAP[x].name}</button>`).join('')}</div>
      <div class="post-columns">
        <div class="post-panel">
          <h3>${chMark(ch)}${esc(ch.name)}</h3>
          ${ch.title?`<div class="field"><div class="label"><label for="dTitle">제목</label><span>직접 수정</span></div><input id="dTitle" class="inp" data-draft="title" value="${esc(d.title||'')}"></div>`:''}
          <div class="field"><div class="label"><label for="dBody">본문</label><span>직접 수정</span></div><textarea id="dBody" class="inp" data-draft="body" rows="${c==='blog'?12:7}">${esc(d.body||'')}</textarea></div>
          <div class="smallbtns post-tools">
            <button class="btn sm primary" type="button" data-act="copyDraft">${ic('copy',14)}홍보 글 복사</button>
            <button class="btn sm" type="button" data-act="rw" data-v="short" ${f.busy?'disabled':''}>더 짧게</button>
            <button class="btn sm" type="button" data-act="rw" data-v="friendly" ${f.busy?'disabled':''}>더 친근하게</button>
            <button class="btn sm" type="button" data-act="rw" data-v="detail" ${f.busy?'disabled':''}>우리 가게 이야기 더 넣기</button>
            ${cap.dict?`<button class="btn sm mic ${dictTarget==='rwVoice'?'on':''}" data-act="dict" data-t="rwVoice">${ic('mic',16)}${dictTarget==='rwVoice'?'말씀하세요… 누르면 적용':'말로 고치기'}</button>`:''}
            <button class="btn sm ghost" type="button" data-act="restore">처음 글로</button>
          </div>
          <div class="post-save-row"><button class="btn sm primary" type="button" data-act="saveDraft">저장하기</button></div>
          ${f.busy?`<div class="row small"><span class="spinner s"></span>${esc(f.busy)}</div>`:''}
        </div>
        <div class="post-panel post-preview">${previewHtml(c,d,f)}</div>
      </div>
    </div>
  </div>
  <div class="mk-card"><div class="mk-body"><div class="row between"><span class="lbl">이번 글에 쓴 자료</span><button class="btn sm" type="button" data-act="openPicker">자료 바꾸고 다시 쓰기</button></div>${usedStrip(f,false)}</div></div>
  <div class="navbar"><button class="btn" type="button" data-act="backInput">← 이전 단계</button><div class="right"><button class="btn next" type="button" data-act="createStep" data-v="3">다음: 쇼츠 생성 →</button></div></div>`;
}
function createShorts(f){
  f.tab='shorts';
  const studio=shortsStudioHtml({...promotionBrief(f,M,S.profile),storeInfo:profileText()});
  return `${createChrome('3. 쇼츠 생성','사장님이 원하는 쇼츠 방식을 먼저 선택하세요. <b>내레이션 쇼츠</b> 또는 <b>영상 쇼츠</b> 중 하나를 고르면 필요한 설정만 보여드려요.')}
  ${studio||`<div class="mk-card"><div class="mk-head"><span class="num">1</span><h2>쇼츠에 쓸 내용 확인</h2><small>생성 전 확인</small></div><div class="mk-body"><p class="small muted">사진을 올리면 15초 쇼츠를 만들 수 있어요.</p><button class="btn" type="button" data-act="uploadForPost">사진 추가</button></div></div>`}
  <div class="mk-card promo-card"><div class="mk-body">${promotionImagesHtml(promotionContext(f))}</div></div>
  <div class="navbar"><button class="btn" type="button" data-act="createStep" data-v="2">← 이전 단계</button><div class="right"><button class="btn skip" type="button" data-act="createStep" data-v="4">쇼츠 건너뛰기 →</button><button class="btn next" type="button" data-act="createStep" data-v="4">다음: 올리기 →</button></div></div>`;
}
function createPublish(f){
  f.whenMode='now';f.paceDropped=[];
  const td=todos(f);
  const rows=CH.filter(c=>UPLOAD_CH.includes(c.id)).map(c=>{
    const on=f.selected.includes(c.id);
    const avail=!!OFFICIAL_PLATFORM[c.id];
    const sub=OFFICIAL_PLATFORM[c.id]?'공식 계정을 연결하고 게시할 수 있어요':c.id==='blog'?'네이버 블로그는 별도 발행 경로를 사용해요':'현재 게시를 지원하지 않아요';
    const job=f.officialJobs?.[OFFICIAL_PLATFORM[c.id]]||f.officialReceipts?.[OFFICIAL_PLATFORM[c.id]]?.job;
    const how=!channelLinked(c.id)?guideMini(c.id,'연결 방법 ›'):'';
    return `<div data-official-channel="${c.id}" class="upload-channel ${f.tab===c.id?'on':''}"><span class="uc-icon" style="background:${c.color}">${esc(c.mark)}</span><button type="button" class="upload-pick" data-act="tab" data-v="${c.id}"><b>${esc(c.name)}</b><small>${esc(sub)}</small><small data-official-row-status aria-live="polite">${job?esc(officialJobLabel(job)):""}</small></button>${how}<button type="button" class="switch upload-switch ${on?'on':''}" role="switch" aria-checked="${on}" data-act="toggleSel" data-v="${c.id}" ${avail?'':'disabled'} aria-label="${esc(c.name)} 올리기"></button></div>`;
  }).join('');
  const times=[['now','지금 공개 게시']];
  const n=f.selected.length;
  return `${createChrome('4. 올리기','마지막 단계입니다. <b>올릴 곳 → 올릴 시간 → 올리기</b> 순서대로 진행하세요.')}
  ${exampleMode?'<div class="banner info" role="status"><span>예시 가게에서는 실제로 올라가지 않아요.</span></div>':''}
  <div class="mk-card">
    <div class="mk-head"><span class="num">1</span><h2>어디에 올릴까요?</h2><small>오른쪽 버튼을 눌러 선택</small></div>
    <div class="mk-body">
      <div class="guide"><b>파란색으로 켜진 채널에만 글을 올립니다.</b> 여러 곳을 선택할 수 있어요. 채널 이름을 누르면 그곳의 올리기 화면이 열려요.</div>
      ${rows}
      <div class="upload-summary">선택됨: ${n}개 채널</div>
    </div>
  </div>
  <div class="mk-card">
    <div class="mk-head"><span class="num">2</span><h2>언제 올릴까요?</h2><small>하나만 선택</small></div>
    <div class="mk-body">
      <div class="guide">연결한 SNS 계정에 지금 공개 게시합니다.</div>
      <div class="time-options">${times.map(([k,l])=>`<button type="button" class="time-choice ${f.whenMode===k?'on':''}" data-act="when" data-v="${k}">${l}</button>`).join('')}</div>
      <div class="upload-note">공식 계정을 연결한 채널에 지금 공개 게시합니다. 예약 게시는 아직 지원하지 않아요.</div>
    </div>
  </div>
  ${aiConnected()&&td.length?todoCard(td):''}
  ${publishPanel(f,td)}
  <div class="navbar"><button class="btn" type="button" data-act="createStep" data-v="3">← 이전 단계</button><div class="right"><button class="btn dark" type="button" data-act="approve" ${n?'':'disabled'}>선택한 채널에 올리기 →</button></div></div>`;
}
function createReview(f){
  const step=flowCreateStep(f);
  return step===3?createShorts(f):step===4?createPublish(f):createPosts(f);
}
function todoCard(td){
  return `<section id="todo" class="card stack" style="border:2px solid var(--accent)">
    <h2>올리기 전에 할 일 ${td.length}개</h2>
    ${td.map(t=>`<div class="stack" style="gap:8px;padding:10px 0;border-top:1px solid var(--line)"><span>${esc(t.text)}</span>${t.pb&&t.pb.field?`<span class="xs muted">“…${esc(snippet(UI.flow.drafts[t.ch][t.pb.field],t.pb.token))}…”</span>`:''}<div class="row">${t.acts.map(([act,label,cls])=>`<button class="btn sm ${cls}" data-act="${act.startsWith('nav:')?'nav':act}" ${act.startsWith('nav:')?`data-v="${act.slice(4)}"`:`data-v="${esc(t.id)}"`}>${esc(label)}</button>`).join('')}</div></div>`).join('')}
  </section>`;
}
function snippet(text,token){const i=String(text).indexOf(token);if(i<0)return token;return String(text).slice(Math.max(0,i-18),i+token.length+18).replace(/\n/g,' ');}
function previewHtml(c,d,f){
  const ch=CHMAP[c];
  const photos=promotionBrief(f,M,S.profile).photos;
  if(c==='shorts'){const lines=[f.topic,...(d.body||'').split('\n').filter(Boolean).slice(0,3),S.profile.name?S.profile.name+'에서 만나요':'편하게 문의해 주세요'];return `<div class="preview"><div class="pv-head">${chMark(ch,22)}15초 쇼츠 · 5개 장면</div><div class="pv-short-story"><div class="shorts-frame">${photos[0]?`<img src="${esc(photos[0].src)}" alt="영상 첫 장면">`:''}<div class="shorts-cap"><span>${esc(f.topic)}</span></div></div><ol>${lines.map((l,i)=>`<li class="small"><span class="muted xs">${i*3}–${(i+1)*3}초</span> ${esc(l)}</li>`).join('')}</ol><span class="xs muted">위의 ‘15초 영상 만들기’를 누르면 재생하고 파일로 저장할 수 있어요.</span></div></div>`;}
  return `<div class="preview"><div class="pv-head">${chMark(ch,22)}이렇게 보여요${photos.length?` · 사진 ${photos.length}장`:''}</div>${photos.length?`<div class="pv-gallery">${photos.map(p=>`<img src="${esc(p.src)}" alt="${esc(p.caption)}" loading="lazy">`).join('')}</div>`:''}<div class="pv-body">${d.title?`<b style="font-size:16px">${esc(d.title)}</b>\n\n`:''}${esc(d.body||'')}</div></div>`;
}
function publishPanel(f,td){
  if(OFFICIAL_PLATFORM[f.tab])return '<section id="official-publish-panel" class="card stack" aria-label="SNS 공식 게시"></section>';
  if(f.tab!=='blog')return '<section class="card stack"><h2>글 복사해서 올리기</h2><button class="btn primary" data-act="copyDraft">글 복사</button></section>';
  // 네이버 블로그에 공개 발행 임시 숨김
  // return '<section id="naver-publish-panel" class="card stack" aria-label="네이버 블로그 공개 발행"></section>';
  return '';
}
function uploadChannels(f){
  const p=S.posts.find(x=>x.id===f?.postId);
  return p?p.channels.filter(c=>CHMAP[c]):[];
}
function uploadInProgress(f){
  return !!f&&Number.isInteger(f.uploadStep)&&f.uploadStep<uploadChannels(f).length;
}
function createDone(f){
  const p=S.posts.find(x=>x.id===f.postId);if(!p)return '';
  const channels=uploadChannels(f);
  const total=channels.length;
  const running=uploadInProgress(f);
  const step=running?f.uploadStep:total;
  const shown=total?running?step+1:total:0;
  const current=running?channels[step]:null;
  const title=current?`${CHMAP[current].name}에 올리는 중`:'업로드 완료';
  const bar=total?Math.round(shown/total*100):0;
  const rows=channels.map((c,i)=>{
    const done=!running||i<step;
    const now=running&&i===step;
    const state=done?'done':now?'now':'wait';
    const label=done?'✓ 완료':now?'올리는 중...':'기다리는 중';
    return `<div class="queue-row ${state}"><span class="queue-num">${i+1}</span><b>${esc(CHMAP[c].name)}</b><span class="queue-state ${state}">${label}</span></div>`;
  }).join('');
  return `<section class="mk-card upload-progress" aria-label="채널 올리기 진행">
    <div class="mk-body">
      <div class="progress-center">
        <span>${running?'선택한 채널에 글을 올리고 있어요':'선택한 채널에 모두 올렸어요'}</span>
        <div class="upload-counter" aria-label="올린 채널 ${shown}개, 선택한 채널 ${total}개">${shown}/${total}</div>
        <h2>${esc(title)}</h2>
        <p>${running?'사장님은 기다리기만 하시면 됩니다. 선택한 순서대로 하나씩 처리할게요.':`${esc(p.topic)} · ${fmtTime(p.when)}`}</p>
      </div>
      <div class="upload-bar" aria-hidden="true"><i style="width:${bar}%"></i></div>
      <div class="upload-queue">${rows}</div>
      ${running?'':`<div class="upload-done"><b>✓ 모두 처리했습니다</b><span>선택한 채널의 업로드가 끝났어요.</span></div>`}
    </div>
  </section>
  <div class="navbar"><button class="btn" type="button" data-act="backChannels">← 채널 선택으로</button><div class="right">${running?'':`<button class="btn dark" type="button" data-act="nav" data-v="status">올린 글 확인하기 →</button>`}</div></div>`;
}
let uploadTimer=0;
function armUploadProgress(){
  if(!exampleMode)return;
  const f=UI.flow;
  if(UI.view!=='create'||!uploadInProgress(f)) return;
  clearTimeout(uploadTimer);
  uploadTimer=setTimeout(()=>{
    if(UI.view!=='create'||UI.flow!==f||!uploadInProgress(f)) return;
    f.uploadStep+=1;
    render();
  },900);
}

/* =========================================================
   자료 고르기 창
   ========================================================= */
function pickerModal(){
  const f=UI.flow;if(!UI.modal||!f)return '';
  const list=Object.values(M).filter(usable).sort((a,b)=>scoreMat(b,f.topic,f.kind)-scoreMat(a,f.topic,f.kind));
  return `<div class="modal-bg" data-act="closeModal"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="pkh" data-stop="1">
    <div class="row between"><h2 id="pkh">이번 글에 쓸 자료</h2><button class="btn sm ghost" data-act="closeModal" aria-label="닫기">${ic('x',18)}</button></div>
    <p class="small muted">주제와 잘 맞는 순서예요. 사진을 누르면 넣고 빼요. 사진은 최대 ${MAX_PROMOTION_PHOTOS}장까지 선택할 수 있어요. 별(대표)은 첫 번째로 고른 사진이에요. (${selectedPhotoMats(f).length}/${MAX_PROMOTION_PHOTOS}장)</p>
    ${list.length?`<div class="lib" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">${list.map(m=>`<button class="pick" ${m.src==='photo'&&m.thumb&&!f.mats.includes(m.id)&&selectedPhotoMats(f).length>=MAX_PROMOTION_PHOTOS?'disabled':''} aria-pressed="${f.mats.includes(m.id)}" data-act="togglePick" data-v="${m.id}">${m.thumb?`<img src="${m.thumb}" alt="">`:`<span style="aspect-ratio:4/3;display:grid;place-items:center">${ic('text',24)}</span>`}<span>${f.photoMat===m.id?'★ ':''}[${esc(m.kind)}] ${esc(m.summary)}</span></button>`).join('')}</div>`:'<p class="muted">쓸 수 있는 자료가 없어요. 사진을 올려주세요.</p>'}
    <div class="row" style="justify-content:flex-end"><button class="btn" data-act="upload">${ic('cam',16)}사진 올리기</button>${f.stage==='review'?`<button class="btn" data-act="pickPhotoOnly">사진만 바꾸기</button><button class="btn primary" data-act="pickDone">이 자료로 글 다시 쓰기</button>`:`<button class="btn primary" data-act="pickDone">완료</button>`}</div>
  </div></div>`;
}

/* =========================================================
   발행(시연) · 현황
   ========================================================= */
function simulateStatus(c,mode,when){
  const t=fmtTime(when);
  if(c==='blog'){
    if(useCreateV2()){
      const hand=!!(UI.flow&&UI.flow.blogHandPosted);
      return hand?{state:'done',text:'직접 올렸어요',hand:true}:{state:'manual',text:'직접 올리기 남음'};
    }
    return S.pcOn?{state:mode==='now'?'done':'sched',text:mode==='now'?'서버에서 올렸어요':'네이버 예약발행 등록 · '+t}:{state:'wait',text:'서버 발행 대기'};
  }
  if(c==='place')return S.conn.place?{state:'sched',text:'블로그 발행 후 1일 내 노출'}:{state:'manual',text:'블로그 새소식 연결 필요'};
  if(c==='daangn')return{state:'manual',text:'복사해서 붙여넣기'};
  if(c==='shorts'&&!S.shortsAudited)return{state:'sched',text:'비공개 업로드 (감사 전)'};
  return mode==='now'?{state:'done',text:'올라갔어요'}:{state:'sched',text:'예약 · '+t};
}
function shownStatusText(c,st){
  if(!st) return '';
  if(useCreateV2()&&c==='blog') return (st.hand||st.text==='직접 올렸어요')?'직접 올렸어요':'직접 올리기 남음';
  return st.text||'';
}
function statusList(p){
  const cls=s=>({done:'good',sched:'info',wait:'warn',manual:'accent'})[s.state]||'';
  return `<section class="card">${p.channels.filter(c=>CHMAP[c]).map(c=>{const st=p.status[c],ch=CHMAP[c];return `<div class="list-row">${chMark(ch)}<b style="flex:1">${ch.name}</b><span class="chip ${cls(st)}">${esc(shownStatusText(c,st))}</span>${p.verified&&st.url?`<a class="btn sm" href="${esc(st.url)}" target="_blank" rel="noopener noreferrer">게시물 보기</a>`:''}${(c==='daangn'&&st.state==='manual')||st.state==='wait'?`<button class="btn sm" data-act="copy" data-p="${p.id}" data-c="${c}">${ic('copy',14)}복사</button>`:''}${st.state==='wait'&&S.pcOn?`<button class="btn sm dark" data-act="retry" data-p="${p.id}" data-c="${c}">다시 보내기</button>`:''}${c==='daangn'&&st.state==='manual'?`<button class="btn sm ghost" data-act="markDone" data-p="${p.id}" data-c="${c}">붙여넣었어요</button>`:''}</div>`;}).join('')}</section>`;
}
function pendingActions(){
  const out=[];
  S.posts.slice().reverse().forEach(p=>p.channels.filter(c=>CHMAP[c]).forEach(c=>{const st=p.status[c];if(!st)return;
    if(st.state==='wait')out.push({p,c,text:`‘${p.topic}’ 블로그 글이 서버 발행을 기다리고 있어요`,acts:[['retry','지금 보내기','dark'],['copy','복사해서 직접 올리기','']]});
    else if(st.state==='manual'&&c==='daangn')out.push({p,c,text:`‘${p.topic}’ 당근 글을 붙여넣어 주세요`,acts:[['copy','글 복사','dark'],['markDone','붙여넣었어요','']]});
    else if(st.state==='manual'&&c==='blog')out.push({p,c,text:`‘${p.topic}’ 블로그 글을 직접 올려 주세요`,acts:[['copy','복사하기','dark'],['markDone','네이버에 올렸어요','']]});
    else if(st.state==='manual'&&c==='place')out.push({p,c,text:`플레이스 소식에 뜨려면 블로그 새소식 연결을 한 번 해주세요`,acts:[['nav:store','방법 보기','dark'],['markDone','했어요','']]});
  }));
  return out;
}
function viewV2LibraryScreen(){
  void ensureLibraryPhotoPreviews();
  const all=Object.values(M).filter(m=>m.src!=='video').sort((a,b)=>b.at-a.at);
  const shown=all.filter(m=>!m.archived);
  const counts={}; shown.forEach(m=>{counts[m.kind]=(counts[m.kind]||0)+1;});
  const f=UI.filter||'전체';
  let list=all.filter(m=>f==='보관함'?m.archived:!m.archived&&(f==='전체'||m.kind===f||(f==='쓰지 않음'&&m.excluded)));
  const q=(UI.libQ||'').trim().toLowerCase();
  if(q) list=list.filter(m=>[m.summary,m.kind,m.text,(m.tags||[]).join(' '),(m.menu||[]).join(' ')].join(' ').toLowerCase().includes(q));
  if(UI.libSort==='pin') list.sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.at-a.at);
  const filters=[['전체',shown.length],...KINDS.map(k=>[k,counts[k]||0]),['쓰지 않음',shown.filter(m=>m.excluded).length],['보관함',all.filter(m=>m.archived).length]].map(([id,n])=>({id,label:n?`${id} ${n}`:id,on:f===id}));
  const made=UI.libTab==='made';
  const madeHtml=!guestMode&&!exampleMode&&AUTH.user?'<section id="member-media-library" class="mj-v2-home-card"></section>':'<p class="mj-v2-helptext">만든 영상과 사진은 로그인한 가게에 모여요.</p>';
  return viewV2Library({
    tab:made?'made':'mine', query:UI.libQ||'', sortLabel:UI.libSort==='pin'?'자주 쓰는 순':'최근 순',
    filters, empty:q?'찾는 자료가 없어요.':'아직 자료가 없어요.',
    cards:list.map(m=>({id:m.id,title:(m.summary||m.text||'자료').slice(0,48),kind:m.kind||'',thumb:matPhoto(m),text:(m.text||m.summary||'정리하는 중이에요').slice(0,120),face:!!(m.faces&&!m.faceApproved),pinned:!!m.pinned,used:m.used?`글에 ${m.used}번 씀`:'아직 안 씀',excluded:!!m.excluded,archived:!!m.archived})),
    madeHtml, helpOpen:!!UI.libHelp,
  });
}
function viewV2StatusScreen(){
  const ps=S.posts.slice().sort((a,b)=>b.when-a.when),wk=weekPosts();
  const avgSec=ps.length?Math.round(ps.reduce((a,p)=>a+(p.approveSec||0),0)/ps.length):null;
  const noEdit=ps.length?Math.round(ps.filter(p=>!p.edited).length/ps.length*100):null;
  const caught=ps.reduce((a,p)=>a+(p.caught||0),0);
  const mats=Object.values(M).filter(m=>m.rep&&!m.archived),usedN=mats.filter(m=>m.used).length;
  const now=new Date();const mon=new Date(now);mon.setHours(0,0,0,0);mon.setDate(now.getDate()-((now.getDay()+6)%7));
  const days=[...Array(7)].map((_,i)=>{const d=new Date(mon);d.setDate(mon.getDate()+i);const k=dayKey(d.getTime());return {key:k,label:WD[d.getDay()],date:d.getDate(),on:UI.statusDay===k,today:k===today(),posted:ps.some(p=>dayKey(p.when)===k)};});
  const end=new Date(mon);end.setDate(mon.getDate()+6);
  const sel=UI.statusDay;
  const list=sel?ps.filter(p=>dayKey(p.when)===sel):ps;
  const faces=Object.values(M).filter(m=>m&&m.faces&&!m.faceApproved&&!m.archived);
  const todos=pendingActions().filter(x=>x.c==='blog'||x.acts.some(a=>a[0]==='copy')).map(x=>({title:x.c==='blog'?'블로그에 직접 올리기':x.text,detail:x.p.topic||'',act:'openPost',value:x.p.id,post:x.p.id,channel:x.c,copy:true}));
  if(faces.length) todos.push({title:`얼굴 나온 사진 ${faces.length}장 확인`,detail:'동의받은 사진만 글에 써요',act:'editMat',value:faces[0].id,copy:false});
  const quota=freeMode&&FREE_QUOTA?`무료 사용 · 글 세트 ${FREE_QUOTA.used}/${FREE_QUOTA.limit}회 · 쇼츠 ${FREE_QUOTA.shortsUsed||0}/${FREE_QUOTA.shortsLimit||2}편`:QUOTA?formatMemberQuota(QUOTA):'';
  const logs=(S.placeStats||[]).slice(-4).reverse().map(s=>`<p class="mj-v2-helptext">${esc(s.week)} · 길찾기 ${s.dir} · 전화 ${s.call}</p>`).join('');
  return viewV2Status({
    quota, range:`${mon.getMonth()+1}월 ${mon.getDate()}일 – ${end.getMonth()+1}월 ${end.getDate()}일`,
    todos, checks:inboxChecks(), days,
    stats:[{label:'올린 글',value:`${ps.length}건`},{label:'이번 주',value:`${wk.length}건`},{label:'만들고 올리기까지',value:avgSec===null?'–':avgSec<60?`${avgSec}초`:`${Math.round(avgSec/60)}분`},{label:'글에 쓴 자료',value:`${usedN}/${mats.length}개`}],
    posts:list.map(p=>{const m=M[p.photoMat]||M[(p.mats||[])[0]];return {id:p.id,title:p.topic||'올린 글',when:fmtTime(p.when),thumb:m&&m.thumb||'',channels:(p.channels||[]).filter(c=>CHMAP[c]).map(c=>{const st=p.status&&p.status[c];const done=!!(st&&(st.state==='done'||st.hand||st.text==='직접 올렸어요'||st.text==='올렸어요'));return {mark:CHMAP[c].mark,color:CHMAP[c].color,done};})};}),
    scores:[{label:'고치지 않고 바로 올린 글',hint:'AI 글이 가게에 잘 맞을수록 올라가요',value:noEdit===null?'–':`${noEdit}%`},{label:'올리기 전에 잡아 고친 실수',hint:'가격·영업시간이 가게 정보와 다를 때',value:`${caught}건`}],
    placeNote:'네이버가 숫자를 열어 주지 않아요. 일주일에 한 번 직접 적어 두면 변화를 보여 드려요.',
    placeOpen:!!UI.v2PlaceSheet, placeLogs:logs,
  });
}
function viewStatus(){
  if(useCreateV2()) return viewV2StatusScreen();
  const ps=S.posts.slice().sort((a,b)=>b.when-a.when),wk=weekPosts();
  const noEdit=ps.length?Math.round(ps.filter(p=>!p.edited).length/ps.length*100):null;
  const avgSec=ps.length?Math.round(ps.reduce((a,p)=>a+(p.approveSec||0),0)/ps.length):null;
  const avgTxt=avgSec===null?'–':avgSec<60?avgSec+'초':Math.round(avgSec/60)+'분';
  const caught=ps.reduce((a,p)=>a+(p.caught||0),0);
  const pa=pendingActions();
  const now=new Date();const mon=new Date(now);mon.setHours(0,0,0,0);mon.setDate(now.getDate()-((now.getDay()+6)%7));
  const days=[...Array(7)].map((_,i)=>{const d=new Date(mon);d.setDate(mon.getDate()+i);return d;});
  const sel=UI.statusDay;
  const list=sel?ps.filter(p=>dayKey(p.when)===sel):ps;
  const mats=Object.values(M).filter(m=>m.rep&&!m.archived),usedN=mats.filter(m=>m.used).length;
  const ls=S.placeStats.slice(-4).reverse();
  const notice=exampleMode?'예시 가게예요. 바꾼 내용은 이번 접속에서만 보이고, 다시 들어오면 처음 예시로 돌아가요.':USE_RDS&&AUTH.user?'내 계정에 안전하게 저장돼요.':DB_STATUS==='ok'?'로그인하면 현황이 내 계정에 저장돼요.':'서버 DB 연결 전에는 이 브라우저에만 저장돼요.';
  const hint=ps.length?`최근 글 ${ps.length}건 중 ${ps.filter(p=>!p.edited).length}건은 고치지 않고 승인했어요. 자료 ${mats.length}개 중 ${usedN}개를 글에 썼어요. 인스타·쇼츠·스레드의 저장·조회 수는 채널을 연결한 뒤에만 가져와요.`:'아직 올린 글이 없어요. 오늘 화면에서 주제를 고르면 여기서 진행을 볼 수 있어요.';
  const tasks=pa.map(x=>{
    const sub=(x.p.status[x.c]||{}).text||'';
    const acts=x.acts.map(([act,label,cls])=>act.startsWith('nav:')
      ?`<button class="stt-btn ${cls==='dark'?'dark':''}" type="button" data-act="nav" data-v="${act.slice(4)}">${label}</button>`
      :`<button class="stt-btn ${cls==='dark'?'dark':''}" type="button" data-act="${act}" data-p="${x.p.id}" data-c="${x.c}">${label}</button>`).join('');
    return `<div class="stt-task">${chMark(CHMAP[x.c],32)}<div class="stt-tasktext"><b>${esc(x.text)}</b><span>${esc(sub)}</span></div><div class="stt-taskacts">${acts}</div></div>`;
  }).join('');
  return `<div class="stt">
  <div class="stt-head">
    <div><h1>현황</h1><p class="stt-lead">이번 주에 할 일과 올린 글의 반응을 한눈에 확인하세요.${S.example?' 지금은 예시 기록이에요.':''}</p><p class="stt-note">${esc(notice)}</p>${quotaLine()}</div>
  </div>
  <section class="stt-card stt-todo">
    <div class="stt-top"><div><h2>오늘 할 일</h2><p>먼저 처리하면 좋은 일만 보여드려요.</p></div>${pa.length?`<span class="stt-count">${pa.length}개 남음</span>`:''}</div>
    ${tasks||'<p class="stt-empty">지금 처리할 일은 없어요.</p>'}
  </section>
  <section class="stt-card">
    <div class="stt-top"><div><h2>이번 주</h2><p>날짜를 누르면 그날 글만 봐요.</p></div><span class="stt-goal">이번 주 ${wk.length}건</span></div>
    <div class="stt-days">${days.map(d=>{const k=dayKey(d.getTime());const dp=ps.filter(p=>dayKey(p.when)===k);const isT=k===today();const soon=dp.some(p=>p.when>Date.now());
      return `<button class="stt-day${isT?' today':''}" type="button" data-act="statusDay" data-v="${k}" aria-pressed="${sel===k}"><span>${WD[d.getDay()]}</span><b>${d.getDate()}</b>${dp.length?`<i class="stt-dot${soon?' soon':''}"></i>`:''}</button>`;}).join('')}</div>
    <div class="stt-summary">
      <div><span>올린 글</span><strong>${ps.length}</strong><small>건</small></div>
      <div><span>이번 주</span><strong>${wk.length}</strong><small>건</small></div>
      <div><span>승인까지 평균</span><strong>${avgSec===null?'–':avgSec<60?avgSec:Math.round(avgSec/60)}</strong><small>${avgSec===null?'':avgSec<60?'초':'분'}</small></div>
      <div><span>활용한 자료</span><strong>${usedN}/${mats.length}</strong><small>개</small></div>
    </div>
  </section>
  <div class="stt-split">
    <section class="stt-card">
      <div class="stt-top"><div><h2>${sel?fmtDay(new Date(sel).getTime())+' 글':'최근 올린 글'}</h2><p>어디에 올렸는지와 현재 상태를 확인하세요.</p></div><button class="stt-link" type="button" data-act="statusDay" data-v="">전체 보기 →</button></div>
      ${list.length?list.map(p=>{const m=M[p.photoMat]||M[(p.mats||[])[0]];
        return `<button class="stt-post" type="button" data-act="openPost" data-v="${p.id}"><span class="stt-thumb">${m&&m.thumb?`<img src="${m.thumb}" alt="">`:ic('text',22)}</span><span class="stt-postmain"><b>${esc(p.topic)}</b><span>${fmtTime(p.when)}${p.when>Date.now()?' 예정':''}${p.edited?' · 고침':''}</span><span class="stt-chs">${p.channels.filter(c=>CHMAP[c]).map(c=>`<i style="background:${CHMAP[c].color}">${CHMAP[c].mark}</i>`).join('')}</span></span><span class="stt-go">›</span></button>`;}).join('')
        :`<p class="stt-empty">${sel?'이날은 올린 글이 없어요.':'아직 올린 글이 없어요.'}</p><button class="stt-btn dark" type="button" data-act="nav" data-v="home">오늘로 가기</button>`}
    </section>
    <section class="stt-card">
      <h2>잘 되고 있나요?</h2>
      <p>복잡한 통계 대신 필요한 결과만 보여드려요.</p>
      <div class="stt-scores">
        <div><span>손대지 않고 승인한 글</span><b>${noEdit===null?'–':noEdit+'%'}</b></div>
        <div><span>승인까지 걸린 시간</span><b>${avgTxt}</b></div>
        <div><span>올리기 전에 잡아 고친 실수</span><b>${caught}건</b></div>
        <div><span>글에 쓴 자료</span><b>${usedN} / ${mats.length}개</b></div>
      </div>
      <p class="stt-hint">${hint}</p>
    </section>
  </div>
  <section class="stt-card">
    <div><h2>네이버 플레이스 반응 기록</h2><p>길찾기·전화 수치를 가끔 기록하면 변화 추이를 볼 수 있어요.</p></div>
    <div class="stt-record">
      <label class="sr" for="psDir">이번 주 길찾기</label><input id="psDir" class="inp" inputmode="numeric" placeholder="이번 주 길찾기">
      <label class="sr" for="psCall">이번 주 전화</label><input id="psCall" class="inp" inputmode="numeric" placeholder="이번 주 전화">
      <button class="stt-btn dark" type="button" data-act="savePs">기록하기</button>
    </div>
    ${ls.length?ls.map(s=>`<div class="stt-log"><span>${esc(s.week)}</span><span>길찾기 <b>${s.dir}</b></span><span>전화 <b>${s.call}</b></span><span>글 ${s.posts}건</span></div>`).join(''):'<p class="stt-empty">아직 기록한 주가 없어요.</p>'}
  </section>
  <details class="stt-fold"><summary>현황에서 보는 숫자는 무엇을 뜻하나요?</summary><div>발행 건수, 승인 시간, 앱이 잡아 고친 실수, 자료 활용처럼 글을 만들고 올리는 데 도움이 되는 항목만 보여줘요. 글 상태를 자세히 보려면 최근 글을 누르세요.</div></details>
  </div>`;
}
function postModal(){
  const p=S.posts.find(x=>x.id===UI.postId);if(!p)return '';
  if(useCreateV2()){
    const chs=p.channels.filter(c=>DRAFT_CH.includes(c)&&c!=='place'&&p.drafts[c]&&p.drafts[c].body);
    const t=chs.includes(UI.postTab)?UI.postTab:chs[0];
    const d=t?p.drafts[t]:null;
    const m=M[p.photoMat];
    const blog=p.status&&p.status.blog;
    const blogPending=!!(p.drafts.blog&&p.drafts.blog.body)&&!(blog&&(blog.hand||blog.text==='직접 올렸어요'));
    return viewV2Post({
      id:p.id, title:p.topic||'', when:fmtTime(p.when)+(p.example?' · 예시':''), thumb:(m&&m.thumb)||'',
      tab:t||'', draftTitle:(d&&d.title)||'', draftBody:(d&&d.body)||'', blogPending,
      channels:chs.map(c=>{const st=p.status[c]||{};const ch=CHMAP[c];return {id:c,name:ch.name,mark:ch.mark,color:ch.color,status:shownStatusText(c,st),copy:c==='blog'&&blogPending,url:st.url||'',posted:st.state==='done'};}),
    });
  }
  const chs=p.channels.filter(c=>DRAFT_CH.includes(c)&&c!=='place'&&p.drafts[c]&&p.drafts[c].body);const t=chs.includes(UI.postTab)?UI.postTab:chs[0];const d=t?p.drafts[t]:null;const m=M[p.photoMat];
  return `<div class="modal-bg" data-act="closeModal"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="pmh" data-stop="1">
    <div class="row between"><div class="stack" style="gap:2px"><h2 id="pmh">${esc(p.topic)}</h2><span class="small muted">${fmtTime(p.when)}${p.when>Date.now()?' 예정':''}${p.example?' · 예시':''}</span></div><button class="btn sm ghost" data-act="closeModal" aria-label="닫기">${ic('x',18)}</button></div>
    ${statusList(p)}
    ${chs.length?`<div class="tabs" role="tablist">${chs.map(c=>`<button class="tab" role="tab" aria-selected="${t===c}" data-act="postTab" data-v="${c}">${CHMAP[c].name}</button>`).join('')}</div>
    <div class="preview">${m&&m.thumb&&CHMAP[t].photo?`<img src="${m.thumb}" alt="" style="width:100%;max-height:260px;object-fit:cover;display:block">`:''}<div class="pv-body">${d.title?`<b>${esc(d.title)}</b>\n\n`:''}${esc(d.body)}</div></div>`:''}
    ${(p.mats||[]).length?`<span class="lbl">쓴 자료</span><div class="used">${p.mats.map(id=>M[id]).filter(Boolean).map(mm=>`<div class="uchip">${matThumb(mm)}<span>${esc(mm.summary)}</span></div>`).join('')}</div>`:''}
    ${postEditBox(p,t,d)}
    <div class="row" style="justify-content:flex-end"><button class="btn" data-act="copyPost" data-v="${t||''}">${ic('copy',16)}이 글 복사</button><button class="btn" data-act="reusePost">같은 주제로 새 글</button><button class="btn ghost" data-act="delPost">기록 지우기</button></div>
  </div></div>`;
}
function viewLanding(){
  // 로그인 연동 전에는 저장된 가게 정보와 관계없이 같은 진입 문구를 사용한다.
  const startTxt='무료로 사용하기';
  const arr='<span class="arr" aria-hidden="true">→</span>';
  const CH=[['네이버 블로그','N','#03C75A','글을 복사해서 바로 붙여 넣어요'],['인스타그램','IG','linear-gradient(135deg,#F58529,#DD2A7B,#8134AF)','글과 사진·영상을 서버에서 게시'],['유튜브 쇼츠','▶','#FF0033','사진으로 15초 영상을 자동 편집'],['스레드','@','#111','공식 연결로 바로 올려요'],['플레이스 소식','P','#03C75A','블로그 글이 소식에 자동으로 떠요'],['페이스북 페이지','f','#1877F2','가게 페이지에 글과 사진·영상 게시']];
  const mk=(c)=>`<span class="mk" style="background:${c[2]}">${c[1]}</span>`;
  const INDS=[['음식점','오늘의 메뉴·재료·단골 이야기'],['카페','신메뉴·디저트·공간 분위기'],['학원·교습소','수업 방식·성적 변화·상담 안내'],['미용·뷰티','시술 전후·스타일 제안'],['동네 가게','입고 소식·추천 상품']];
  const icons={cam:'<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',chat:'<path d="M4 5h16v11H9l-5 4z"/>',ok:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',spark:'<path d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3"/>',shield:'<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',book:'<path d="M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h10"/>',clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',heart:'<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>'};
  const I=(k,sz=30)=>`<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[k]}</svg>`;
  const MI={bowl:'<path d="M3 11h18a9 9 0 0 1-18 0z"/><path d="M8 7c0-1.5 1-1.5 1-3M12 7c0-1.5 1-1.5 1-3M16 7c0-1.5 1-1.5 1-3"/>',cup:'<path d="M4 8h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M16 10h2a2.5 2.5 0 0 1 0 5h-2"/>',book:'<path d="M4 5c3-1 5-1 8 1v14c-3-2-5-2-8-1z"/><path d="M20 5c-3-1-5-1-8 1v14c3-2 5-2 8-1z"/>',cut:'<circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/><path d="M8 16L19 4M16 16L5 4"/>',bag:'<path d="M5 8h14l-1 12H6z"/><path d="M9 8a3 3 0 0 1 6 0"/>'};
  const ichip=(t,k,bg,fg)=>`<span class="chip" style="background:${bg}"><span class="lg2" style="color:${fg}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${MI[k]}</svg></span>${t}</span>`;
  const cchip=(c,bg)=>`<span class="chip" style="background:${bg}"><span class="lg2"><span class="mk" style="background:${c[2]};width:26px;height:26px;border-radius:8px;font-size:11px">${c[1]}</span></span>${c[0]}</span>`;
  const row1=[ichip('음식점','bowl','#F2643A','#F2643A'),cchip(CH[0],'#03A94E'),ichip('카페','cup','#A0652C','#A0652C'),cchip(CH[1],'linear-gradient(90deg,#F58529,#DD2A7B,#8134AF)'),ichip('학원·교습소','book','#2F6BFF','#2F6BFF'),cchip(CH[2],'#E8002D'),ichip('미용·뷰티','cut','#DB2777','#DB2777'),cchip(CH[3],'#222'),ichip('동네 가게','bag','#0B8F86','#0B8F86'),cchip(CH[4],'#16A34A'),cchip(CH[5],'#FF6F0F')].join('');
  const row2=['오늘의 메뉴','신메뉴 소식','수강생 모집','시술 전후','입고 소식','단골 이야기','이벤트 안내','계절 한정','후기 모음','영업시간 안내'].map((t,i)=>`<span class="chip" style="background:${['#FFD84D','#7DD3FC','#C4B5FD','#FDA4AF','#86EFAC','#FDBA74'][i%6]};color:#0A2A33;padding-left:20px">#${t}</span>`).join('');
  return `${publicHeaderMarkup({current:'home',signedIn:!!AUTH.user,shopAction:'enter'})}<div class="ld">
  <section class="ld-hero">
    <div class="blob b1"></div><div class="blob b2"></div><div class="rings" aria-hidden="true"><span></span><span></span><span></span></div>
    <div class="in">
      <div class="stack" style="gap:28px">
        <span class="pill"><i></i>소상공인 AI 마케팅 · 하루 1분</span>
        <h1 class="mega"><span class="line">사진 한 장</span><span class="line">하루 <span class="t">1분</span>이면</span><span class="line"><span class="hl">손님이 와요.<svg viewBox="0 0 400 30" preserveAspectRatio="none" aria-hidden="true"><path d="M4 22 C 90 6, 200 4, 396 16"/></svg></span></span></h1>
        <p class="lead">가게 사진 한 장 올리고 질문 한두 개에 답하면, 마중물이 블로그·인스타·쇼츠까지 채널마다 다른 글을 써요. 사장님은 읽어보고 <b style="color:var(--ink)">‘올리기’</b>만 누르면 끝이에요.</p>
        <div class="row" style="gap:12px;flex-wrap:wrap"><a class="bt pri" href="/?mode=guest">${startTxt} ${arr}</a><a class="bt" href="/?mode=example">예시 가게로 둘러보기</a></div>
      </div>
      <div>
        <div class="phone" aria-label="사용 흐름 미리보기" role="img">
          <div class="scene on"><div class="sc-top"><span>① 사진 올리기</span><span>오늘</span></div><div class="sc-ph"><div class="cup"></div><span class="steam"></span><span class="steam"></span><span class="steam"></span></div><div class="bubble"><b>찍은 사진 1장</b><br>마중물이 무슨 사진인지 알아서 읽어요</div><div class="okbtn">이 사진으로 글 만들기</div></div>
          <div class="scene"><div class="sc-top"><span>② 한 줄 답하기</span><span>질문 1/2</span></div><div class="bubble">이 라떼, 손님들이 제일 좋아하는 점은요?</div><div class="bubble" style="background:var(--surface);border:1px solid var(--line);margin-left:40px"><span class="typing">직접 만든 흑당 시럽이요</span></div><div class="bubble">좋아요! 이 말이 글의 핵심이 돼요.</div><div class="okbtn">글 만들기</div></div>
          <div class="scene"><div class="sc-top"><span>③ 채널별 글 완성</span><span>6곳</span></div><div class="chgrid">${CH.map(c=>`<div class="chc">${mk(c)}<span>${c[0]}</span></div>`).join('')}</div><div class="bubble">채널마다 길이·말투·해시태그를 다르게 썼어요</div><div class="okbtn">읽어보고 올리기</div></div>
          <div class="scene"><div class="sc-top"><span>④ 사장님 확인</span><span></span></div><div class="done-ring">${I('ok',40).replace('currentColor','#fff')}</div><p style="text-align:center;font-weight:900;font-size:18px;margin:0">올리기 완료!</p><p style="text-align:center;font-size:12.5px;color:var(--muted);margin:6px 18px 0">사장님이 확인한 글만 올라가요</p><div class="okbtn">현황에서 확인하기</div></div>
        </div>
        <div class="dots" aria-hidden="true"><b class="on"></b><b></b><b></b><b></b></div>
      </div>
    </div>
  </section>


  <section style="padding-top:20px;padding-bottom:70px"><div class="in">
    <div class="stack rv" style="gap:14px"><span class="eb">On the way</span><h2 class="sec">글 한 편이 올라가면,<br>손님이 줄지어 찾아와요</h2></div>
    <div class="street rv" id="ldStreet" role="img" aria-label="블로그·인스타·쇼츠 트램을 타고 온 손님들과 길을 걸어온 손님들이 우리 가게 문으로 들어가는 그림">
      <div class="cloud" style="top:30px;width:90px;animation-delay:-6s"></div><div class="cloud" style="top:64px;width:60px;animation-delay:-24s;animation-duration:55s"></div>
      <div class="wire"></div><div class="pole" style="left:18%"></div><div class="pole" style="left:52%"></div>
      <div class="counter" aria-hidden="true">이 그림 속 들어온 손님 <b id="ldCnt">0</b>명</div>
      <div class="rail"></div>
      <div class="tram" aria-hidden="true">${[['쇼츠',CH[2],'#F2643A'],['인스타',CH[1],'#8134AF'],['블로그',CH[0],'#0B6E8A']].map(c=>`<div class="car" style="--hc:${c[2]}"><div class="wins"><i></i><i style="--hc:#E0A33B"></i><i></i></div><div class="lab">${mk(c[1])}<span>${c[0]}</span></div><span class="wh a"></span><span class="wh b"></span></div>`).join('')}</div>
      <div class="walkway"></div>
      <div class="shop" aria-hidden="true"><div class="sign">우리 가게</div><div class="awn"></div><span class="open">OPEN</span><div class="door"></div><div class="win"></div></div>
      ${[['#F2643A','블로그 보고 왔어요',0,'#3B2A20'],['#0B6E8A','',1.5,'#111'],['#6D5BD0','플레이스 소식 봤어요',3,'#7A4B2A'],['#16A34A','',4.5,'#3B2A20'],['#E0A33B','SNS에서 봤어요',6,'#111'],['#DB2777','',7.5,'#5B3A1E']].map((c,i)=>`<div class="pp walker" style="--c:${c[0]};--hair:${c[3]};--sx:${8+i*12}%;animation-delay:-${c[2]}s" aria-hidden="true"><div class="bd"><i class="ar b"></i><i class="lg b"></i><i class="lg f"></i><i class="bo"></i><i class="hd"></i><i class="ar f"></i></div>${c[1]?`<span class="say">${c[1]}</span>`:''}</div>`).join('')}
      ${[['#8134AF','인스타 보고!',0,40],['#FF0033','',0.35,110],['#0B6E8A','쇼츠 봤어요',0.7,180],['#F2643A','',1.05,250]].map(c=>`<div class="pp hop walker" style="--c:${c[0]};--hx:calc(var(--stop) + ${c[3]}px * var(--k,1) + 20px);animation-delay:${c[2]}s" aria-hidden="true"><div class="bd"><i class="ar b"></i><i class="lg b"></i><i class="lg f"></i><i class="bo"></i><i class="hd"></i><i class="ar f"></i></div>${c[1]?`<span class="say">${c[1]}</span>`:''}</div>`).join('')}
    </div>
  </div></section>
  <div class="marqwrap" aria-hidden="true"><div class="marq r1"><div>${row1}${row1}</div></div><div class="marq r2"><div>${row2}${row2}</div></div></div>

  <section style="padding-top:80px;padding-bottom:40px"><div class="in rv">
    <div class="stats">
      <div><b data-count="1">0<small>분</small></b><span class="small muted">사장님이 하루에 쓰는 시간</span></div>
      <div><b data-count="6">0<small>곳</small></b><span class="small muted">한 번에 준비되는 채널</span></div>
      <div><b data-count="5">0<small>개</small></b><span class="small muted">업종별 맞춤 질문·주의어</span></div>
      <div><b data-count="100">0<small>%</small></b><span class="small muted">사장님이 확인한 글만 올라가요</span></div>
    </div>
  </div></section>

  <section id="ld-how"><div class="in">
    <div class="stack rv" style="gap:14px"><span class="eb">How it works</span><h2 class="sec">세 번만 누르면<br>오늘 홍보는 끝나요</h2></div>
    <div class="cards">
      ${[['01','cam','사진을 찍어 올려요','오늘 만든 메뉴, 수업 장면, 새로 들어온 상품. 휴대폰으로 찍은 그대로 괜찮아요.','30초'],['02','chat','한두 개 질문에 답해요','“손님이 제일 좋아하는 점은?” 같은 질문에 말로 답해도 돼요. 이게 남들과 다른 글을 만들어요.','20초'],['03','ok','읽어보고 올리기','채널별로 다 써진 글을 확인하고 누르면 끝. 틀린 가격·시간은 마중물이 먼저 고쳐놔요.','10초']].map((c,i)=>`<div class="fc rv" style="transition-delay:${i*.08}s"><span class="corner">${I(c[1])}</span><span class="big">${c[0]}</span><span class="tag">${c[4]}</span><h3>${c[2]}</h3><p class="small muted" style="line-height:1.7">${c[3]}</p></div>`).join('')}
    </div>
  </div></section>

  <section class="dark" id="ld-why"><div class="in" style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:56px;align-items:center">
    <div class="stack rv" style="gap:20px"><span class="eb">Why Majungmul</span><h2 class="sec" style="color:#fff">마중물 한 바가지가<br>물을 끌어올리듯</h2>
      <p class="lead">펌프에 붓는 첫 물 한 바가지처럼, 사장님의 한 줄이 손님을 끌어오는 글이 돼요. 마중물은 그 한 줄을 받아 매일 꾸준히 채널을 채웁니다.</p>
      <div class="stack" style="gap:12px;margin-top:6px">${['가게 정보와 자료는 한 번만 넣어두면 계속 써요','글을 쓸 때마다 관련 자료만 골라서 써요','올리기 전에 가격·영업시간을 자동으로 맞춰봐요'].map(t=>`<div class="row" style="gap:12px;align-items:flex-start"><span style="color:#FF9A73;flex:none;margin-top:2px">${I('ok',20)}</span><span style="color:#DDEFF3">${t}</span></div>`).join('')}</div>
    </div>
    <div class="pump rv" aria-hidden="true"><svg viewBox="0 0 400 400" style="position:absolute;inset:0;width:100%;height:100%"><rect x="70" y="70" width="260" height="300" rx="34" fill="none" stroke="#2D5964" stroke-width="3"/></svg><div style="position:absolute;left:73px;right:73px;top:73px;bottom:33px;overflow:hidden;border-radius:32px"><div class="water" style="border-radius:0"><div class="wave"></div></div></div><div style="position:absolute;left:0;right:0;top:28%;text-align:center;font-weight:900;font-size:clamp(26px,3vw,36px);color:#fff;letter-spacing:-0.04em;text-shadow:0 2px 12px rgba(0,0,0,.25)">한 줄 → 6곳</div></div>
  </div></section>

  <section><div class="in">
    <div class="stack rv" style="gap:14px"><span class="eb">Difference</span><h2 class="sec">흔한 AI 글 말고,<br>우리 가게 이야기</h2><p class="lead">사장님만 아는 한마디가 들어가면 글이 달라져요. 아래는 이해를 돕기 위한 예시예요.</p></div>
    <div class="vs rv">
      <div class="card bad"><span class="tag" style="background:#E5E7EB;color:#4B5563">일반 AI 글</span><p style="margin:16px 0 0;line-height:1.8">분위기 좋은 카페에서 맛있는 라떼를 즐겨보세요! 정성을 다해 만든 음료와 편안한 공간이 여러분을 기다립니다. 많은 방문 부탁드립니다.</p></div>
      <div class="card good"><span class="tag" style="background:var(--mint);color:var(--teal)">마중물 글</span><p style="margin:16px 0 0;line-height:1.8">시럽을 사지 않고 <span class="hlt">매일 아침 흑당을 직접 졸여요.</span> 그래서 단맛이 끝까지 진하지 않고 깔끔해요. <span class="hlt">오후 3시 전</span>에 오시면 갓 졸인 시럽으로 만들어 드려요.</p></div>
    </div>
    <div class="cards c4">
      ${[['spark','업종별 질문','음식점·카페·학원마다 손님이 궁금해할 질문을 달리 물어요'],['book','자료 자동 선택','쌓인 사진·메뉴판 중 오늘 글에 맞는 것만 골라 써요'],['shield','틀린 정보 자동 수정','가게 정보와 다른 가격·시간은 올리기 전에 고쳐놔요'],['heart','과장 표현 걸러내기','업종별로 쓰면 안 되는 표현을 미리 피해요']].map((c,i)=>`<div class="fc rv" style="transition-delay:${i*.06}s"><span class="corner">${I(c[0],26)}</span><h3 style="margin-top:44px;font-size:19px">${c[1]}</h3><p class="small muted" style="line-height:1.7">${c[2]}</p></div>`).join('')}
    </div>
  </div></section>

  <section style="background:var(--surface2,#F4F8F9)"><div class="in">
    <div class="stack rv" style="gap:14px"><span class="eb">For your shop</span><h2 class="sec">우리 업종에 맞게<br>처음부터 다르게 물어봐요</h2></div>
    <div class="cards c5">${INDS.map((c,i)=>`<div class="fc rv" style="transition-delay:${i*.05}s;padding:26px 22px"><h3 style="font-size:19px">${c[0]}</h3><p class="small muted" style="line-height:1.6">${c[1]}</p></div>`).join('')}</div>
    <div class="stack rv" style="gap:14px;margin-top:40px"><span class="eb">Channels</span><h2 class="sec">한 번 쓰면<br>여섯 곳에 맞춰 나가요</h2></div>
    <div class="cards">${CH.map((c,i)=>`<div class="fc rv" style="transition-delay:${i*.05}s;flex-direction:row;align-items:center;gap:16px;padding:22px"><span class="mk" style="background:${c[2]};width:46px;height:46px;border-radius:14px;font-size:15px">${c[1]}</span><div class="stack" style="gap:2px"><b style="font-size:16.5px">${c[0]}</b><span class="small muted">${c[3]}</span></div></div>`).join('')}</div>
  </div></section>

  <section id="ld-faq"><div class="in" style="max-width:860px">
    <div class="stack rv" style="gap:14px"><span class="eb">FAQ</span><h2 class="sec">자주 묻는 질문</h2></div>
    <div class="stack" style="gap:12px">
      ${[['글이 마음대로 올라가나요?','아니요. 사장님이 ‘올리기’를 누른 글만 올라가요. 그 전엔 언제든 고치거나 지울 수 있어요.'],['네이버 블로그는 어떻게 올라가나요?','글을 복사해서 네이버 블로그에 바로 붙여 넣어요. 서버가 블로그에 올리지는 않아요.'],['비밀번호를 맡겨야 하나요?','아니요, 받지 않아요. 블로그와 플레이스 비밀번호는 입력하지 않아요.'],['자료를 많이 올리면 비용이 늘어나나요?','올릴 때 한 번만 짧게 정리해 두고, 글을 쓸 땐 관련 자료 몇 개만 골라 쓰기 때문에 매번 다 읽지 않아요.'],['플레이스 통계도 볼 수 있나요?','네이버가 외부에 통계를 열어주지 않아 자동으로는 못 가져와요. 일주일에 한 번 숫자만 적어두시면 변화를 보여드려요.']].map(q=>`<details class="rv"><summary>${q[0]}</summary><p class="small muted" style="line-height:1.8;margin:14px 0 0">${q[1]}</p></details>`).join('')}
    </div>
  </div></section>

  <section class="cta"><div class="rings" aria-hidden="true"><span></span><span></span><span></span></div><div class="in" style="align-items:center;gap:26px">
    <span class="eb" style="color:#BFEAF3">Start today</span>
    <h2 class="sec" style="color:#fff">오늘 찍은 사진 한 장이<br>첫 마중물이 돼요</h2>
    <p class="lead" style="color:#D4EEF4;text-align:center">사진을 올리고 바로 시작하세요. 주제와 설명은 필요할 때만 더하면 돼요.</p>
    <div class="row" style="gap:12px;justify-content:center;flex-wrap:wrap"><a class="bt" href="/?mode=guest">${startTxt} ${arr}</a><a class="bt" style="background:transparent;color:#fff;border-color:rgba(255,255,255,.5)" href="/?mode=example">예시 가게 보기</a></div>
  </div></section>
  </div>${publicFooterMarkup()}`;
}

function measureStreet(){
  const st=document.getElementById('ldStreet'); if(!st) return;
  const r=st.getBoundingClientRect(), d=st.querySelector('.door').getBoundingClientRect(), tr=st.querySelector('.tram');
  const door=d.left-r.left+d.width/2-20, tw=tr.offsetWidth;
  st.style.setProperty('--door',door+'px'); st.style.setProperty('--tw',tw+'px');
  st.style.setProperty('--stop',Math.max(10,door-tw-60)+'px'); st.style.setProperty('--k',(tw/360).toFixed(2));
}
window.addEventListener('resize',()=>{if(UI.view==='landing')measureStreet();});
function initStreet(){
  const st=document.getElementById('ldStreet'); if(!st) return;
  measureStreet();
  let n=0; const cnt=st.querySelector('#ldCnt');
  st.querySelectorAll('.walker').forEach(w=>w.addEventListener('animationiteration',e=>{
    if(e.target!==w) return;
    n++; cnt.textContent=n; cnt.classList.remove('bump'); void cnt.offsetWidth; cnt.classList.add('bump');
    const p=document.createElement('span'); p.className='plus'; p.textContent='+1'; p.style.left=(parseFloat(getComputedStyle(st).getPropertyValue('--door'))+20)+'px'; st.appendChild(p); setTimeout(()=>p.remove(),1200);
  }));
}
let LD_TIMERS=[];let LD_OBS=null;
function stopLanding(){LD_TIMERS.forEach(t=>clearInterval(t));LD_TIMERS=[];if(LD_OBS){LD_OBS.disconnect();LD_OBS=null;}}
function initLanding(){
  stopLanding();
  const root=document.querySelector('.ld'); if(!root) return;
  const reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scenes=[...root.querySelectorAll('.scene')], dots=[...root.querySelectorAll('.dots b')];
  let k=0;
  const show=i=>{scenes.forEach((s,j)=>s.classList.toggle('on',j===i));dots.forEach((d,j)=>d.classList.toggle('on',j===i));};
  if(!reduce) LD_TIMERS.push(setInterval(()=>{k=(k+1)%scenes.length;show(k);},2800));
  const count=el=>{const n=+el.dataset.count, unit=el.querySelector('small').outerHTML; if(reduce){el.innerHTML=n+unit;return;} const t0=performance.now(),d=1200; const step=t=>{const p=Math.min(1,(t-t0)/d),e=1-Math.pow(1-p,3);el.innerHTML=Math.round(n*e)+unit;if(p<1)requestAnimationFrame(step);};requestAnimationFrame(step);};
  initStreet();
  const rvs=root.querySelectorAll('.rv'), cnts=root.querySelectorAll('[data-count]');
  if(!('IntersectionObserver' in window)||reduce){rvs.forEach(e=>e.classList.add('in-view'));cnts.forEach(count);return;}
  LD_OBS=new IntersectionObserver(es=>es.forEach(en=>{if(!en.isIntersecting)return;const el=en.target;el.classList.add('in-view');el.querySelectorAll('[data-count]').forEach(c=>{if(!c.dataset.done){c.dataset.done=1;count(c);}});LD_OBS&&LD_OBS.unobserve(el);}),{threshold:.12,rootMargin:'0px 0px -40px 0px'});
  rvs.forEach(e=>LD_OBS.observe(e));
}
function closeAppHelp(){
  const menu=document.getElementById('appHelpMenu');
  if(menu) menu.hidden=true;
  const btn=document.querySelector('.app-help');
  if(btn) btn.setAttribute('aria-expanded','false');
}
function render(){
  closeAppHelp();
  const nextOfficialScope=guestMode?'guest:'+freeKey:AUTH.user?.id||'signed-out';
  if(nextOfficialScope!==officialAccountScope||UI.flow!==officialFlowScope){resetOfficialPublish();officialAccountScope=nextOfficialScope;officialFlowScope=UI.flow;}
  setMediaAccount(!guestMode&&!exampleMode&&AUTH.user?.id?AUTH.user.id:null);
  // Restored drafts may still point to a temporarily hidden channel. Keep saved data.
  if(UI.flow){if(!DRAFT_CH.includes(UI.flow.tab))UI.flow.tab='blog';UI.flow.selected=(UI.flow.selected||[]).filter(c=>UPLOAD_CH.includes(c));UI.flow.paceDropped=(UI.flow.paceDropped||[]).filter(c=>UPLOAD_CH.includes(c));}
  if(UI.view==='setup'&&AUTH.user&&!guestMode&&!exampleMode) openMemberCreate();
  renderNav();
  const v=UI.view;
  if(UI.menuProfile&&UI.menuProfile!==S.profile)clearMenuImport();
  if(UI.menuBusy&&!(v==='store'||(v==='setup'&&UI.setupStep===3)))stopMenuImport();
  if(v!=='create'&&UI.flow?.preparing)cancelPhotoPreparation();
  if(v!=='create'&&UI.flow?.stage==='gen'){generationGate.cancel();uploadVersion++;UI.flow.stage='input';}
  if(v!=='create'||UI.flow?.stage!=='review')clearMediaStudio();
  const isMarketing=v==='landing'||v==='login'||v==='signup';
  document.body.classList.toggle('landing',isMarketing);
  const v2Create=v==='create'&&useCreateV2()&&!!UI.flow&&(UI.flow.stage==='gen'||UI.flow.stage==='done'||UI.flow.stage==='input'||(UI.flow.stage==='review'&&[2,3,4].includes(flowCreateStep(UI.flow))));
  const v2Flow=useCreateV2()&&v==='store'&&!!(UI.v2Step||UI.v2Panel);
  document.body.classList.toggle('mj-v2-screen',v2Create);
  document.body.classList.toggle('mj-v2-app',useCreateV2()&&!isMarketing&&!v2Create);
  document.body.classList.toggle('mj-v2-flow',v2Flow);
  document.body.classList.toggle('mj-v2-channels',v2Flow&&UI.v2Panel==='channels');
  document.body.classList.toggle('mj-v2-guest',useCreateV2()&&guestMode);
  document.body.classList.toggle('mj-v2-public',useCreateV2()&&isMarketing);
  $('#main').innerHTML=v==='landing'?viewLanding():v==='login'?viewLogin():v==='signup'?viewSignup():v==='account'?viewAccount():v==='setup'?viewSetup():v==='home'?viewHome():v==='library'?viewLibrary():v==='create'?viewCreate():v==='status'?viewStatus():viewStore();
  if(v==='landing') initLanding(); else stopLanding();
  if(v==='login'||v==='signup'||v==='account') setTimeout(()=>{const el=$('#authEmail')||$('#acctEmail');el&&el.focus();if(v==='signup')paintSignupRules();},0);
  $('#modal').innerHTML=UI.modal==='picker'?pickerModal():UI.modal==='photoSrc'?photoSourceModal():UI.modal==='libAdd'?libAddModal():UI.modal==='delMat'?delMatModal():UI.modal==='text'?textModal():UI.modal==='post'?postModal():UI.modal==='editMat'?editMatModal():UI.modal==='channelCred'?channelCredModal():UI.modal==='v2Resume'?v2ResumeModal():'';
  if(v==='create'&&UI.flow?.stage==='review'&&flowCreateStep(UI.flow)===3){mountMediaCards(render);mountPromotionImages(promotionContext(UI.flow),render);}
  if(v==='create'&&UI.flow?.stage==='review'&&flowCreateStep(UI.flow)===4)hydratePromotionImages(promotionContext(UI.flow),render);
  // 네이버 블로그에 공개 발행 임시 숨김
  // mountNaverPublish(!exampleMode&&v==='create'&&UI.flow?.stage==='review'&&flowCreateStep(UI.flow)===4&&UI.flow.tab==='blog'?{
  //   account:!guestMode&&AUTH.user?AUTH.user.email:'guest',flow:UI.flow,
  //   getDraft:()=>{syncInputs();const f=UI.flow;return {title:f.drafts.blog.title||'',text:f.drafts.blog.body||'',...promotionPublishMedia(f,promotionBrief(f,M,S.profile))};}
  // }:null);
  mountNaverPublish(null);
  const officialFlow=UI.flow;
  const officialAccount=!guestMode&&AUTH.user?AUTH.user.email:'guest';
  const officialManage=UI.modal==='channelCred'&&OFFICIAL_PLATFORM[UI.channelCredId];
  const officialActive=officialManage||(v==='create'&&officialFlow?.stage==='review'&&flowCreateStep(officialFlow)===4);
  mountOfficialPublish(officialActive?{
    account:officialAccount,flow:officialManage?S:officialFlow,manageOnly:!!officialManage,example:exampleMode||!!UI.v2Preview,
    getVideo:()=>officialFlow?completedShorts({...promotionBrief(officialFlow,M,S.profile),storeInfo:profileText()})?.blob||null:null,
    videoSourceKey:()=>officialFlow?promotionImageKey({...promotionBrief(officialFlow,M,S.profile),topic:officialFlow.topic+'\n'+profileText()}):'',
    getDraft:platform=>{syncInputs();const f=officialFlow,c=OFFICIAL_CHANNEL[platform],d=f?.drafts?.[c]||{};return {title:d.title||f?.topic||'',text:d.body||'',...(f?promotionPublishMedia(f,promotionBrief(f,M,S.profile)):{photos:[]})};},
    mediaLabel:()=>officialFlow?v2MediaLabel(officialFlow):'사진 0장',
    persist:()=>officialManage?persist(true):persistFlow(true),
    onSelect:platform=>{if(UI.flow===officialFlow){officialFlow.tab=OFFICIAL_CHANNEL[platform];render();}},
    onJob:(platform,job)=>{if(UI.flow===officialFlow&&officialAccount===(!guestMode&&AUTH.user?AUTH.user.email:'guest'))recordOfficialPost(officialFlow,platform,job);}
  }:null,officialManage||OFFICIAL_PLATFORM[officialFlow?.tab]||null,officialManage?'official-account-panel':'official-publish-panel');
  if(UI.v2Focus){const id=UI.v2Focus;UI.v2Focus='';const node=document.getElementById(id);if(node)node.scrollIntoView({block:'center'});}
  mountMemberMediaLibrary(v==='library'&&(!useCreateV2()||UI.libTab==='made')&&!guestMode&&!exampleMode&&AUTH.user?document.getElementById('member-media-library'):null);
  if(v==='create'&&UI.flow?.stage==='input')mountCover();
  armUploadProgress();
}
function textModal(){return `<div class="modal-bg" data-act="closeModal"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="tmh" data-stop="1"><div class="row between"><h2 id="tmh">글·후기 붙여넣기</h2><button class="btn sm ghost" data-act="closeModal" aria-label="닫기">${ic('x',18)}</button></div><p class="small muted">예전에 쓴 블로그 글, 손님 후기, 공지 문구를 붙여넣으면 사실과 말투를 정리해 자료로 써요. 손님 실명·연락처는 지워주세요.</p><label class="sr" for="tmText">붙여넣을 글</label><textarea id="tmText" class="inp" rows="8"></textarea><div class="row" style="justify-content:flex-end"><button class="btn primary" data-act="saveText">자료함에 넣기</button></div></div></div>`;}
function libAddModal(){if(useCreateV2()) return viewV2LibAdd(); return `<div class="modal-bg" data-act="closeModal"><div class="modal prep-modal" role="dialog" aria-modal="true" aria-labelledby="lah" data-stop="1"><h2 id="lah">자료 추가</h2><p class="small muted">어떤 자료를 추가하시겠어요?</p><button class="prep-source" type="button" data-act="upload">사진·파일 선택</button><button class="prep-source" type="button" data-act="textMat">글 붙여넣기</button><div class="row" style="justify-content:flex-end;margin-top:8px"><button class="btn" type="button" data-act="closeModal">닫기</button></div></div></div>`;}
function delMatModal(){
  const m=M[UI.delAsk];
  const name=m?(m.summary||m.kind||'이 자료'):'이 자료';
  return `<div class="modal-bg" data-act="closeModal"><div class="modal prep-modal" role="dialog" aria-modal="true" aria-labelledby="dmh" data-stop="1"><h2 id="dmh">정말 삭제하시겠습니까?</h2><p class="small">${esc(name)}</p><div class="row" style="justify-content:flex-end;margin-top:8px"><button class="btn" type="button" data-act="closeModal">취소</button><button class="btn primary" type="button" data-act="confirmDelMat">확인</button></div></div></div>`;
}
function snapEditDraft(){
  const m=M[UI.editId], prev=(UI.editDraft||{}).text, from=$('#emText');
  return {
    summary:($('#emSummary')||{}).value||'',
    tags:($('#emTags')||{}).value||'',
    kind:($('#emKind')||{}).value||'',
    ends:($('#emEnds')||{}).value||'',
    text:from?from.value:(prev!=null?prev:(m&&m.text)||'')
  };
}
function editMatNeedsText(kind){return kind==='글'||kind==='후기';}
function editMatModal(){
  const m=M[UI.editId]; if(!m)return '';
  const d=UI.editDraft||{};
  const kind=d.kind!=null&&d.kind!==''?d.kind:(m.kind||KINDS[0]);
  const summary=d.summary!=null?d.summary:(m.summary||'');
  const tags=d.tags!=null?d.tags:(m.tags||[]).join(', ');
  const ends=d.ends!=null?d.ends:(m.ends||'');
  const text=d.text!=null?d.text:(m.text||'');
  const menus=UI.editMenus||(m.menu||[]).slice();
  const menuOpts=S.profile.menu||[];
  const needText=editMatNeedsText(kind);
  return `<div class="modal-bg" data-act="closeModal"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="emh" data-stop="1">
    <div class="row between"><h2 id="emh">자료 수정</h2><button class="btn sm ghost" data-act="closeModal" aria-label="닫기">${ic('x',18)}</button></div>
    ${useCreateV2()?`<div class="mj-v2-libacts">${m.archived?`<p class="mj-v2-helptext">보관함에 있는 자료예요</p><button type="button" class="mj-v2-outline" data-act="unarchive" data-v="${m.id}">꺼내기</button>`:''}<button type="button" class="mj-v2-flow-go" data-act="useMat" data-v="${m.id}">이 자료로 글쓰기</button>${m.faces&&!m.faceApproved?`<button type="button" class="mj-v2-outline" data-act="approveFace" data-v="${m.id}">동의받았어요</button><button type="button" class="mj-v2-outline" data-act="excl" data-v="${m.id}">이 사진 쓰지 않기</button>`:''}<button type="button" class="mj-v2-outline" data-act="pin" data-v="${m.id}">${m.pinned?'고정 해제':'자주 쓰는 자료로 고정'}</button>${m.faces&&!m.faceApproved?'':`<button type="button" class="mj-v2-outline" data-act="excl" data-v="${m.id}">${m.excluded?'다시 쓰기':'글에 쓰지 않기'}</button>`}<button type="button" class="mj-v2-outline" data-act="delMat" data-v="${m.id}">지우기</button></div>`:''}
    <p class="small muted">종류·설명·연결된 메뉴를 고치면 다음 글부터 반영돼요. 사진 자체는 바꾸지 않아요.</p>
    ${matPhoto(m)?`<div class="row" style="justify-content:center"><img src="${matPhoto(m)}" alt="" style="max-width:100%;max-height:160px;border-radius:12px;object-fit:contain;background:#fff"></div>`:''}
    <div class="stack" style="gap:12px">
      <div class="stack" style="gap:6px"><label class="lbl" for="emKind">종류</label><select id="emKind" class="inp">${KINDS.map(k=>`<option value="${k}" ${kind===k?'selected':''}>${k}</option>`).join('')}</select></div>
      <div class="stack" style="gap:6px"><label class="lbl" for="emSummary">설명</label><input id="emSummary" class="inp" maxlength="80" value="${esc(summary)}" placeholder="40자 안팎으로 무엇이 보이는지"></div>
      <div class="stack" style="gap:6px"><label class="lbl" for="emTags">태그 <span class="muted xs">쉼표로 구분 · 최대 6개</span></label><input id="emTags" class="inp" value="${esc(tags)}" placeholder="예: 시그니처, 점심, 테이크아웃"></div>
      <div class="stack" style="gap:6px"><span class="lbl">연결된 ${IND[S.profile.industry].item||'메뉴'}</span>
        ${menuOpts.length?`<div class="row" style="gap:6px">${menuOpts.map(x=>{const on=menus.includes(x.name);return `<button type="button" class="tab" style="height:40px" aria-pressed="${on}" data-act="editMatMenu" data-v="${esc(x.name)}">${esc(x.name)}</button>`;}).join('')}</div>`:`<p class="small muted">우리 가게에 등록된 메뉴가 없어요. [우리 가게]에서 먼저 추가해 주세요.</p>`}
      </div>
      <div class="stack" style="gap:6px"><label class="lbl" for="emEnds">이벤트 끝나는 날 <span class="muted xs">없으면 비워두세요</span></label><input id="emEnds" class="inp" type="date" value="${esc(ends)}"></div>
      ${needText?`<div class="stack" style="gap:6px"><label class="lbl" for="emText">내용 <span class="chip warn">필수</span></label><textarea id="emText" class="inp" rows="6" placeholder="${kind==='후기'?'손님 후기·리뷰 내용을 적어주세요':'글·공지·블로그 내용을 적어주세요'}" required>${esc(text)}</textarea><span class="xs muted">${kind} 종류는 내용을 꼭 넣어야 저장돼요.</span></div>`:''}
    </div>
    <div class="row" style="justify-content:flex-end;margin-top:8px"><button class="btn ghost" data-act="closeModal">취소</button><button class="btn primary" data-act="saveEditMat">저장</button></div>
  </div></div>`;
}

/* =========================================================
   이벤트
   ========================================================= */
function syncInputs(){const f=UI.flow;if(!f)return;const t=$('#fTopic'),n=$('#fNote');if(t)f.topic=t.value;if(n)f.note=n.value;}
function updateSetupNext(){
  if(UI.view!=='setup'||UI.setupStep!==2)return;
  const next=$('#setupNext');if(!next)return;
  const p=S.profile,ready=!!(p.name.trim()&&p.area.trim()&&p.hours.trim());
  next.disabled=!ready;next.classList.toggle('primary',ready);next.textContent=ready?'다음':'이름·동네·영업시간을 적어주세요';
}
document.addEventListener('input',e=>{
  const el=e.target;
  if(el.id==='authPass'||el.id==='authPass2'||el.id==='authTerms'){paintSignupRules();return;}
  if(el.id==='libQ'){UI.libQ=el.value;const pos=el.selectionStart;render();const n=$('#libQ');if(n){n.focus();try{n.setSelectionRange(pos,pos);}catch(_){}}return;}
  if(el.id==='qAsk'){UI.qAsk=el.value;return;}
  if(el.id==='qAns'){UI.qDraft=el.value;return;}
  if(el.dataset.v2hoursfree!=null){UI.v2HoursText=el.value;UI.v2HoursFree=true;UI.v2HoursTouched=true;return;}
  if(el.dataset.field){const k=el.dataset.field;S.profile[k]=el.value;if(k==='industry'){S.profile.industryPicked=!!IND[el.value];clearMenuImport();S.profile.banned=Array.from(new Set((IND[el.value]?IND[el.value].banned:[]).concat((S.profile.banned||[]).filter(b=>!Object.values(IND).some(t=>t.banned.includes(b))))));S.topics=null;render();}if((k==='name'||k==='area')&&UI.flow&&promotionBasicsReady()&&UI.flow.generateError==='가게 이름과 동네를 먼저 적어주세요.'){UI.flow.generateError='';const alert=document.querySelector('.prep [role="alert"]');if(alert)alert.remove();}S.example=false;persist();if(UI.v2Panel)markV2StoreSave();updateGenerateButton();updateSetupNext();return;}
  if(el.dataset.mrName!=null&&UI.menuReview){UI.menuReview[Number(el.dataset.mrName)].name=el.value;return;}
  if(el.dataset.mrPrice!=null&&UI.menuReview){UI.menuReview[Number(el.dataset.mrPrice)].price=el.value;return;}
  if(el.dataset.extra){S.profile.extra=S.profile.extra||{};S.profile.extra[el.dataset.extra]=el.value;persist();markV2StoreSave();return;}
  if(el.dataset.sns){S.profile.sns=S.profile.sns||emptySns();S.profile.sns[el.dataset.sns]=el.value;S.example=false;persist();markV2StoreSave();return;}
  if(el.dataset.draft&&UI.flow){const f=UI.flow;f.drafts[f.tab]=f.drafts[f.tab]||{title:'',body:''};f.drafts[f.tab][el.dataset.draft]=el.value;clearTimeout(UI.rvT);if(el.closest&&el.closest('.mj-v2')){const preview=document.querySelector(el.dataset.draft==='title'?'.mj-v2-title':'.mj-v2-copy');if(preview)preview.textContent=el.value;const count=el.closest('.mj-v2').querySelector('[data-count]');if(count&&el.dataset.draft==='body')count.textContent=`${[...String(el.value||'').trim()].length.toLocaleString('ko-KR')} / ${Number(count.dataset.max||0).toLocaleString('ko-KR')}자`;if(!exampleMode){UI.v2Save='saving';paintV2Save('저장 중');}UI.rvT=setTimeout(async()=>{const ok=await persistFlow(true);if(!exampleMode){UI.v2Save=ok===false?'error':'saved';paintV2Save(v2SaveLabel());}const retry=document.getElementById('mj-v2-retry');if(retry)retry.hidden=exampleMode||ok!==false;},700);return;}UI.rvT=setTimeout(()=>{persistFlow();const pos=el.selectionStart,id=el.id;render();const n=document.getElementById(id);if(n){n.focus();try{n.setSelectionRange(pos,pos);}catch(_){}}},700);return;}
  if(el.id==='fWhyD'&&UI.flow){UI.flow.whyDetail=el.value;persistFlow();return;}
  if(el.dataset.pq!=null&&UI.flow){UI.flow.answers=UI.flow.answers||{};UI.flow.prepQuestions=flowQuestions(UI.flow).slice();UI.flow.answers[el.dataset.pq]=el.value;persistFlow();return;}
  if(el.id==='v2Seen'&&UI.flow&&M[UI.flow.photoMat]){const mat=M[UI.flow.photoMat];mat.summary=el.value;clearTimeout(UI.v2SeenT);const id=mat.id;UI.v2SeenT=setTimeout(()=>saveMat(M[id]),700);return;}
  if(el.id==='fTopic'||el.id==='fNote'){if(UI.flow){const key=el.id==='fTopic'?'topic':'note';UI.flow.prepEdits=UI.flow.prepEdits||{};UI.flow.prepEdits[key]=(UI.flow.prepEdits[key]||0)+1;if(key==='topic'){UI.flow.topicAuto=false;UI.flow.topicFrom='';}}syncInputs();persistFlow();updateGenerateButton();const st=$('#stTopic');if(st&&el.id==='fTopic'){const ok=!!el.value.trim();st.textContent=(ok?'✓':'○')+' 주제 입력';st.classList.toggle('ok',ok);}}
});
document.addEventListener('toggle',e=>{if(e.target&&e.target.id==='prepMore')UI.prepOpen=!!e.target.open;},true);
document.addEventListener('change',e=>{
  const el=e.target;
  if(el.id==='aiProvider'||el.id==='menuProvider'){cancelPhotoPreparation();generationGate.cancel();stopMenuImport();UI.menuError='';saveAiPreference(el.value);applyAiProvider(el.value);if(UI.flow)UI.flow.generateError='';S.topics=null;persist();render();runQueue();return;}
  if(el.dataset.v2hour){const h=ensureV2Hours(); h[el.dataset.v2hour]=el.value; h.custom=true; UI.v2HoursFree=false; UI.v2HoursTouched=true; render(); return;}
  if(el.dataset.sel){toggleSel(el.dataset.sel);}
  if(el.dataset.mr&&UI.menuReview){UI.menuReview[Number(el.dataset.mr)].ok=el.checked;}
  if(el.dataset.kind&&M[el.dataset.kind]){const m=M[el.dataset.kind];m.kind=el.value;m.status='ready';m.summary=m.summary==='정리 전 자료 · 종류를 골라주세요'?el.value+' 자료':m.summary;saveMat(m);render();}
  if(el.id==='emKind'&&UI.modal==='editMat'){UI.editDraft=snapEditDraft();UI.editDraft.kind=el.value;render();setTimeout(()=>{const t=$('#emText');if(t)t.focus();},0);}
});
function toggleSel(c){const f=UI.flow;if(!f)return;const i=f.selected.indexOf(c);if(i>=0)f.selected.splice(i,1);else{if(paceBlocked(c,f.whenMode==='now'?Date.now():f.when)){toast(`${CHMAP[c].name}${eunNeun(CHMAP[c].name)} 그날 이미 올렸어요.`);render();return;}f.selected.push(c);}if(c==='blog')f.blogOptOut=!f.selected.includes('blog');if(c==='place'&&f.selected.includes('place')&&!f.selected.includes('blog'))toast('플레이스 소식은 블로그 글이 있어야 떠요');render();}
function setPhotoFromMats(f){
  const photos=f.mats.map(id=>M[id]).filter(m=>m&&m.src==='photo'&&m.thumb&&!m.archived);
  const p=photos.find(m=>m.id===f.photoMat)||photos[0];
  if(f.photoMat!==p?.id)f.photoAck=false;
  f.photo=p?p.thumb:null;f.photoMat=p?p.id:null;
}
function savePhotoSelection(f){
  cancelPhotoPreparation();clearPhotoPreparation(f);setPhotoFromMats(f);
  if(f.photoMat)rememberCover(f.photoMat);
  else{S.coverPhoto=null;S.coverOff=true;persistFlow();}
}

document.addEventListener('click',e=>{
  const menu=document.getElementById('appHelpMenu');
  if(!menu||menu.hidden) return;
  const t=e.target;
  if(t&&t.closest&&(t.closest('.app-help')||t.closest('#appHelpMenu'))) return;
  closeAppHelp();
});
document.addEventListener('keydown',e=>{if(e.key==='Escape') closeAppHelp();});
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-act]');if(!b||b.disabled)return;
  if(b.dataset.act==='closeModal'&&e.target.closest('[data-stop]')&&!e.target.closest('button'))return;
  if(b.tagName==='INPUT')return;
  const a=b.dataset.act,v=b.dataset.v;syncInputs();
  if(UI.flow?.stage==='review'&&await handlePromotionImageAction(a,v,promotionContext(UI.flow),render))return;
  if(['saveMediaCard','makeMediaVideo','makePhotoVideo','cancelMediaVideo'].includes(a)&&UI.flow?.stage==='review')mediaStudioHtml(promotionBrief(UI.flow,M,S.profile));
  if(await handleMediaAction(a,v,render,toast))return;
  if(a!=='libMore') UI.libMore=null;
  if(a!=='v2Account') UI.v2Account=false;
  if(a==='nav'||a==='ldStart'||a==='ldDemo'||a==='goFree'||a==='logout'||a==='doLogin'||a==='doSignup'||a==='goLanding'||a==='v2Leave'||a==='openSetup') UI.userNav=true;
  switch(a){
    case 'retryPhotoStore': await storePhotoFile(v); render(); break;
    case 'refreshAi': await refreshAi(); break;
    case 'testAi': await testAi(); break;
    case 'appHelp': {
      const menu=document.getElementById('appHelpMenu');
      const open=!!(menu&&menu.hidden);
      if(menu) menu.hidden=!open;
      b.setAttribute('aria-expanded',open?'true':'false');
      break;
    }
    case 'hideGuideTip': try{localStorage.setItem('mj-guide-tip','1');}catch(_){} render(); break;
    case 'nav': {
      if(guestMode&&!useCreateV2()&&!['create','library','status','login','signup'].includes(v)){UI.flow=createFlow();UI.view='create';UI.modal=null;render();break;}
      if(v==='create'){
        if(blockNewPost()) break;
        if(useCreateV2()&&v2DraftInProgress()){UI.modal='v2Resume';render();break;}
        if(!UI.flow||UI.flow.stage==='done'){UI.flow=createFlow();S.draftFlow=null;persist();}
        if(useCreateV2()) UI.v2Prep='photo';
      }
      UI.v2Step=0; UI.v2Panel=''; UI.v2FillEdit=false; UI.view=v; UI.modal=null; UI.authErr=''; render(); window.scrollTo(0,0); break;
    }
    case 'doLogin': {
      const email=((($('#authEmail')||{}).value)||'').trim().toLowerCase();
      const pass=((($('#authPass')||{}).value)||'');
      if(!validEmail(email)){UI.authErr='이메일 형식을 확인해 주세요';render();break;}
      if(!pass){UI.authErr='비밀번호를 입력해 주세요';render();break;}
      b.disabled=true;
      try{
        const {res,data}=await apiFetch('/api/auth/login',{method:'POST',body:JSON.stringify({email,password:pass})});
        if(res.status===503){UI.authErr='서버 DB가 아직 연결되지 않았어요';b.disabled=false;render();break;}
        if(!res.ok||!data||!data.ok){UI.authErr=(data&&data.error)||'로그인에 실패했어요';b.disabled=false;render();break;}
        authGen++;
        USE_RDS=true;
        saveSession({id:data.user.id,email:data.user.email,name:data.user.name||''});
        AUTH.admin=!!data.admin;
        if(freeMode||exampleMode){window.location.assign('/');break;}
        const next=sessionStorage.getItem('mj_next');
        if(next&&next.startsWith('/billing')){sessionStorage.removeItem('mj_next');window.location.assign(next);break;}
        toast(`${data.user.name||'사장님'}, 환영해요`);
        await afterAuth(); break;
      }catch(_){UI.authErr='서버에 연결하지 못했어요';b.disabled=false;render();break;}
    }
    case 'doSignup': {
      const name=((($('#authName')||{}).value)||'').trim();
      const email=((($('#authEmail')||{}).value)||'').trim().toLowerCase();
      const pass=((($('#authPass')||{}).value)||'');
      const pass2=((($('#authPass2')||{}).value)||'');
      if(!name){UI.authErr='이름을 입력해 주세요';render();break;}
      if(!validEmail(email)){UI.authErr='이메일 형식을 확인해 주세요';render();break;}
      if(pass.length<8){UI.authErr='비밀번호는 8자 이상으로 해주세요';render();break;}
      if(pass!==pass2){UI.authErr='비밀번호 확인이 같지 않아요';render();break;}
      if(useCreateV2()&&!(($('#authTerms')||{}).checked)){UI.authErr='약관에 동의해 주세요';render();break;}
      b.disabled=true;
      try{
        const {res,data}=await apiFetch('/api/auth/signup',{method:'POST',body:JSON.stringify({email,password:pass,name})});
        if(res.status===503){UI.authErr='서버 DB가 아직 연결되지 않았어요';b.disabled=false;render();break;}
        if(!res.ok||!data||!data.ok){UI.authErr=(data&&data.error)||'가입에 실패했어요';b.disabled=false;render();break;}
        authGen++;
        USE_RDS=true;
        saveSession({id:data.user.id,email:data.user.email,name:data.user.name||name});
        AUTH.admin=false;
        if(freeMode||exampleMode){window.location.assign('/');break;}
        toast('가입했어요. 새 글을 만들어 볼까요?');
        await afterAuth(data.user.name||name); break;
      }catch(_){UI.authErr='서버에 연결하지 못했어요';b.disabled=false;render();break;}
    }
    case 'saveAccount': {
      if(!AUTH.user){UI.view='login';render();break;}
      const prevName=AUTH.user.name||'';
      const name=((($('#acctName')||{}).value)||'').trim();
      const email=((($('#acctEmail')||{}).value)||'').trim().toLowerCase();
      const pass=((($('#acctPass')||{}).value)||'');
      const pass2=((($('#acctPass2')||{}).value)||'');
      const cur=((($('#acctCur')||{}).value)||'');
      if(!validEmail(email)){UI.authErr='이메일 형식을 확인해 주세요';render();break;}
      if(pass&&pass.length<8){UI.authErr='비밀번호는 8자 이상으로 해주세요';render();break;}
      if(pass!==pass2){UI.authErr='비밀번호 확인이 같지 않아요';render();break;}
      if((email!==AUTH.user.email||pass)&&!cur){UI.authErr='이메일이나 비밀번호를 바꿀 때는 현재 비밀번호가 필요해요';render();break;}
      b.disabled=true;
      try{
        const {res,data}=await apiFetch('/api/auth/account',{method:'PUT',body:JSON.stringify({name,email,currentPassword:cur,newPassword:pass})});
        if(!res.ok||!data||!data.ok){UI.authErr=(data&&data.error)||'계정 저장에 실패했어요';b.disabled=false;render();break;}
        UI.authErr='';
        saveSession({id:data.user.id,email:data.user.email,name:data.user.name||''});
        applyMemberShopName(data.user.name||name, prevName);
        stampAccount();
        persist(true);
        render();
        toast('가입 정보를 저장했어요');
        break;
      }catch(_){UI.authErr='서버에 연결하지 못했어요';b.disabled=false;render();break;}
    }
    case 'logout': {
      authGen++;
      USE_RDS=false; QUOTA=null; UI.channelCreds={};
      AUTH.admin=false; saveSession(null); UI.view='landing'; UI.landingByUser=true;
      toast('로그아웃했어요'); render(); window.scrollTo(0,0);
      try{await apiFetch('/api/auth/logout',{method:'POST',body:'{}'});}catch(_){}
      break;
    }
    case 'reset': if(!UI.resetAsk){UI.resetAsk=true;toast('한 번 더 누르면 예시를 지우고 빈 가게로 시작해요');setTimeout(()=>UI.resetAsk=false,4000);break;} { const ind=S.profile.industry; S=baseState(); UI.indPicked=false; S.profile.industry='restaurant'; S.profile.banned=IND[S.profile.industry].banned.slice(); Object.keys(M).filter(id=>M[id].example).forEach(id=>deleteMat(id)); UI.resetAsk=false; UI.setupStep=1; persist(); if(AUTH.user&&!exampleMode){openMemberCreate();} else UI.view='setup'; render(); window.scrollTo(0,0); } break;
    case 'aiTopics': await doTopics(b); break;
    case 'pickTopic': { const t=curTopics().list[Number(b.dataset.i)]; await startFromTopic(t); break; }
    case 'undoToast': if(UI.undo){const run=UI.undo;UI.undo=null;const t=$('#toast');if(t)t.hidden=true;run();} break;
    case 'inboxAll': UI.inboxOpen=true; render(); break;
    case 'inYes': case 'inNo': resolveInbox(b.dataset.i,a==='inYes'); break;
    case 'nextQ': S.qIndex=(S.qIndex||0)+1; UI.qAsk=null; UI.qDraft=''; persist(); render(); setTimeout(()=>{const el=$('#qAns')||$('#qAsk');el&&el.focus();},0); break;
    case 'saveQ': { const q=((($('#qAsk')||{}).value)||activeQuestion()).trim(); const t=((UI.qDraft||($('#qAns')||{}).value)||'').trim(); if(!q){toast('질문을 적어주세요'); const qe=$('#qAsk'); qe&&qe.focus(); break;} if(!t){toast('답을 먼저 적어주세요'); const ae=$('#qAns'); ae&&ae.focus(); break;} S.stories.push({q,a:t,at:Date.now()}); S.qIndex=(S.qIndex||0)+1; UI.qAsk=null; UI.qDraft=''; S.example=false; await persist(true); render(); toast(USE_RDS&&AUTH.user?'가게 이야기에 저장했어요. 내 계정에도 저장돼요':'가게 이야기에 저장했어요. 다음 글부터 들어가요'); break; }
    case 'dict': toggleDict(b.dataset.t); break;
    case 'libAdd': UI.modal='libAdd'; render(); break;
    case 'libTab': UI.libTab=v==='made'?'made':'mine'; render(); if(UI.libTab==='made') refreshMemberMediaLibrary(); break;
    case 'camLib': UI.modal=null; render(); openPicker($('#fileCam')); break;
    case 'v2PlaceSheet': UI.v2PlaceSheet=true; render(); break;
    case 'v2PlaceClose': UI.v2PlaceSheet=false; render(); break;
    case 'libHelp': UI.libHelp=!UI.libHelp; render(); break;
    case 'libSort': UI.libSort=UI.libSort==='pin'?'recent':'pin'; render(); break;
    case 'libMore': UI.libMore=UI.libMore===v?null:v; render(); break;
    case 'useMat': {
      const m=M[v]; if(!m) break;
      if(m.status==='pending'){toast('아직 정리 중이에요. 끝나면 글로 쓸 수 있어요');break;}
      if(m.status==='error'){toast('정리에 실패한 자료라 글로 쓸 수 없어요');break;}
      if(m.archived){toast('보관함에서 꺼낸 뒤에 글로 쓸 수 있어요');break;}
      if(m.excluded){toast('쓰지 않음으로 둔 자료예요. 다시 쓰기로 바꾼 뒤에 글로 쓸 수 있어요');break;}
      if(blockNewPost()) break;
      UI.flow=newFlow((m.topicIdea||m.summary||'').slice(0,40),[m.id],m.kind||null);
      setPhotoFromMats(UI.flow);UI.flow.topicAuto=true;UI.flow.topicFrom='photo';
      UI.view='create'; render(); window.scrollTo(0,0);void preparePhoto(); break;
    }
    case 'upload': UI.modal=null; UI.uploadForPost=false; render(); openPicker($('#fileLib')); break;
    case 'uploadForPost': UI.uploadForPost=true; UI.uploadQuick=v==='quick'||UI.view!=='create'; openPicker($('#fileLib')); break;
    case 'shoot': UI.uploadForPost=true; UI.uploadQuick=v==='quick'||v==='new'||UI.view!=='create'; if(v==='new'){ if(blockNewPost()) break; UI.flow=createFlow(); } openPicker($('#fileCam')); break;
    case 'openPhotoSrc': UI.modal='photoSrc'; render(); break;
    case 'homePhoto': {
      if(blockNewPost()) break;
      if(useCreateV2()){
        if(v2DraftInProgress()){UI.modal='v2Resume';render();break;}
        if(!UI.flow||UI.flow.stage==='done') UI.flow=createFlow();
        UI.v2Prep='photo'; UI.view='create'; UI.modal=null; render(); window.scrollTo(0,0); break;
      }
      if(!UI.flow||UI.flow.stage==='done') UI.flow=createFlow();
      UI.modal='photoSrc'; render(); break;
    }
    case 'scrollTopics': { const el=document.getElementById('homeTopics'); if(el) el.scrollIntoView({behavior:'smooth',block:'start'}); break; }
    case 'homeHelp': location.assign('/guide'); break;
    case 'photoShoot': UI.modal=null; UI.uploadForPost=true; render(); openPicker($('#fileCam')); break;
    case 'photoAlbum': UI.modal=null; UI.uploadForPost=true; render(); openPicker($('#fileLib')); break;
    case 'photoLib': UI.modal='picker'; render(); break;
    case 'setTopic': { const f=UI.flow; if(!f) break; f.prepEdits=f.prepEdits||{};f.prepEdits.topic=(f.prepEdits.topic||0)+1;f.topic=v; f.topicAuto=false; f.topicFrom=''; persistFlow(); render(); break; }
    case 'setFlowInd': {
      const f=UI.flow; if(!f||!IND[v]||(!guestMode&&shopHasIndustry())) break;
      const prev=flowIndustry(f);
      const prevLabels=prev?(IND[prev].topics||[]).map(t=>t.title).concat(WHY[prev]||[]):[];
      S.profile.industry=v;
      S.profile.industryPicked=true;
      S.profile.banned=Array.from(new Set(IND[v].banned.concat((S.profile.banned||[]).filter(b=>!Object.values(IND).some(t=>t.banned.includes(b))))));
      S.topics=null; UI.indPicked=true;
      f.industry=v;
      f.aud=(f.aud||[]).filter(a=>(AUD[v]||[]).includes(a));
      f.why=(f.why||[]).filter(w=>(WHY[v]||[]).includes(w));
      if(!(f.why||[]).some(w=>WHY_DETAIL.includes(w))) f.whyDetail='';
      if(!String(f.topic||'').trim()||f.topicFrom==='shop'||prevLabels.includes(f.topic)){
        const next=shopTopic(v);
        if(next){f.topic=next; f.topicAuto=true; f.topicFrom='shop';}
      }
      persistFlow(true); render();
      toast('업종을 가게 기본 정보에 저장했어요');
      if(selectedPhotoMats(f).length)void preparePhoto(f,true);
      break;
    }
    case 'retryPhotoPreparation': await preparePhoto(UI.flow,true); break;
    case 'suggestTopic': {
      const f=UI.flow; if(!f) break;
      if(selectedPhotoMats(f).length){await preparePhoto(f,true);break;}
      const pm=M[f.photoMat];
      if(pm&&pm.status==='pending'&&cap.sample){toast('아직 사진을 읽고 있어요. 잠시 후 다시 눌러주세요');break;}
      let idea=photoTopic(pm), from='photo';
      if(!idea){
        const ind=flowIndustry(f);
        if(!ind){toast('가게 정보에 업종이 없어요. 업종을 먼저 골라주세요.');break;}
        idea=shopTopic(ind); from='shop';
      }
      if(!idea){toast('주제를 직접 적어주세요.');break;}
      f.topic=idea; f.topicAuto=true; f.topicFrom=from; persistFlow(); render();
      break;
    }
    case 'moreQ': UI.prepOpen=true; UI.moreQ=true; render(); break;
    case 'v2Leave': UI.v2Menu=false; UI.modal=null; UI.view='home'; render(); window.scrollTo(0,0); break;
    case 'v2Account': UI.v2Account=!UI.v2Account; render(); break;
    case 'v2OpenGuide': try{localStorage.setItem('mj-guide-tip','1');}catch(_){} location.assign('/guide'); break;
    case 'homeIdea': {
      if(blockNewPost()) break;
      if(useCreateV2()&&v2DraftInProgress()){UI.modal='v2Resume';render();break;}
      if(!UI.flow||UI.flow.stage==='done') UI.flow=createFlow();
      UI.v2Prep='idea'; UI.view='create'; UI.modal=null; render(); window.scrollTo(0,0); break;
    }
    case 'goLanding': if(guestMode){window.location.assign('/?mode=landing');break;} UI.landingByUser=true; UI.view='landing'; UI.modal=null; render(); window.scrollTo(0,0); break;
    case 'ldScroll': { const el=document.getElementById('ld-'+v); if(el) el.scrollIntoView({behavior:'smooth'}); break; }
    case 'ldStart': {
      S.seenLanding=true;
      if(AUTH.user){
        if(!shopBelongsToUser()) beginFreshShop();
        openMemberCreate();
        persist(); render(); window.scrollTo(0,0); break;
      }
      if(S.setupDone&&!S.example){
        if(DB_STATUS==='ok'){UI.view='login'; UI.authErr='';}
        else UI.view='home';
      }else{
        if(S.example){S=baseState(); S.seenLanding=true; Object.keys(M).filter(id=>M[id].example).forEach(id=>deleteMat(id));}
        UI.indPicked=false; UI.setupStep=1; UI.view='setup';
      }
      persist(); render(); window.scrollTo(0,0); break;
    }
    case 'ldDemo': window.location.assign('/?mode=example'); break;
    case 'goFree': window.location.assign('/?mode=guest'); break;
    case 'openSetup': { if(freeMode&&!useCreateV2()) break; if(useCreateV2()){UI.view='store'; UI.v2Panel=''; UI.v2FillEdit=false; UI.v2Hours=null; UI.v2Step=v2FirstEmptyStep(v2ShopProgress()); UI.modal=null; render(); window.scrollTo(0,0); break;} if(AUTH.user&&!exampleMode){openMemberCreate(); render(); window.scrollTo(0,0); break;} const r=reqStatus(); const p=S.profile; UI.setupStep=!p.name||!p.area||!p.hours?2:r.missing.some(x=>x.label==='차별점')&&r.missing.length===1?4:3; UI.view='setup'; render(); window.scrollTo(0,0); break; }
    case 'v2Edit': { UI.view='store'; UI.v2Panel=''; UI.v2FillEdit=true; UI.v2Hours=null; UI.v2Step=Number(v)||2; UI.modal=null; render(); window.scrollTo(0,0); break; }
    case 'v2Panel': { UI.view='store'; UI.v2Step=0; UI.v2FillEdit=false; UI.v2Panel=v; UI.v2Save=''; UI.modal=null; if(v==='ai') void refreshAi(); if(v==='channels') refreshOfficialLinks(); render(); window.scrollTo(0,0); break; }
    case 'v2PanelClose': UI.v2Panel=''; UI.v2Save=''; render(); window.scrollTo(0,0); break;
    case 'v2FillLater': UI.v2Step=0; UI.v2Panel=''; UI.v2FillEdit=false; UI.view='store'; render(); window.scrollTo(0,0); break;
    case 'v2FillBack': UI.v2Step=Math.max(1,(UI.v2Step||1)-1); render(); window.scrollTo(0,0); break;
    case 'v2FillNext': {
      const step=UI.v2Step||1;
      if(step===1&&!(S.profile.industryPicked||S.profile.name||S.example)){toast('업종을 골라 주세요');break;}
      if(step===2&&!(S.profile.name.trim()&&S.profile.area.trim())){toast('이름과 동네를 적어 주세요');break;}
      if(step===3){
        const saved=String(S.profile.hours||'').trim();
        if(UI.v2HoursTouched){
          if(UI.v2HoursFree){const text=String(UI.v2HoursText||'').trim(); if(!text){toast('영업시간을 적어 주세요');break;} S.profile.hours=text;}
          else {const sentence=v2HoursSentence(ensureV2Hours()); if(!sentence){toast('여는 날과 시간을 골라 주세요');break;} S.profile.hours=sentence;}
        }else if(!saved){const sentence=v2HoursSentence(ensureV2Hours()); if(!sentence){toast('여는 날과 시간을 골라 주세요');break;} S.profile.hours=sentence;}
      }
      if(step===4&&!v2TraitsOk(S.profile)){toast('가게 특징을 골라 주세요');break;}
      if(step===5&&!v2MenuOk(S.profile)){toast('대표 메뉴를 하나 이상 넣어 주세요');break;}
      if(step===6&&!(S.profile.strengths||[]).length){toast('자랑을 하나 이상 적어 주세요');break;}
      if(step===7&&!S.profile.tone) S.profile.tone='warm';
      S.example=false; S.setupDone=v2ShopProgress().every(Boolean)||S.setupDone;
      const ok=await persist(true);
      if(ok===false){toast('저장하지 못했어요. 다시 시도해 주세요.');break;}
      if(UI.v2FillEdit){UI.v2FillEdit=false; UI.v2Step=0; render(); window.scrollTo(0,0); break;}
      UI.v2Step=step>=7?8:step+1; render(); window.scrollTo(0,0); break;
    }
    case 'v2HourDay': { const h=ensureV2Hours(); if(UI.v2HoursFree){h.open=h.open||'10:00';h.close=h.close||'21:00';} h.days=h.days.includes(v)?h.days.filter(d=>d!==v):h.days.concat([v]); UI.v2HoursFree=false; UI.v2HoursTouched=true; render(); break; }
    case 'v2HourPreset': { const h=ensureV2Hours(); const [open,close]=String(v).split('|'); h.open=open; h.close=close; h.custom=false; if(!h.days.length) h.days=['화','수','목','금','토','일']; UI.v2HoursFree=false; UI.v2HoursTouched=true; render(); break; }
    case 'v2HourCustom': { const h=ensureV2Hours(); h.custom=true; h.open=h.open||'10:00'; h.close=h.close||'21:00'; UI.v2HoursFree=false; UI.v2HoursTouched=true; render(); break; }
    case 'v2Break': { const h=ensureV2Hours(); h.breakOn=!h.breakOn; UI.v2HoursFree=false; UI.v2HoursTouched=true; render(); break; }
    case 'v2Place': S.conn.place=!S.conn.place; S.example=false; persist(); markV2StoreSave(); render(); break;
    case 'v2BanSuggest': { const t=String(v||'').trim(); if(!t||(S.profile.banned||[]).includes(t)) break; S.profile.banned=(S.profile.banned||[]).concat([t]); S.example=false; markV2StoreSave(); render(); break; }
    case 'v2Ai': { saveAiPreference(v); applyAiProvider(v); if(UI.flow) UI.flow.generateError=''; S.topics=null; persist(); render(); break; }
    case 'setInd': clearMenuImport(); UI.indPicked=true; S.profile.industry=v; S.profile.industryPicked=!!IND[v]; S.profile.banned=Array.from(new Set(IND[v].banned.concat((S.profile.banned||[]).filter(b=>!Object.values(IND).some(t=>t.banned.includes(b)))))); S.topics=null; S.example=false; persist(); render(); break;
    case 'setupStep': UI.setupStep=Number(v); render(); window.scrollTo(0,0); break;
    case 'setupDone': S.setupDone=true; S.example=false; persist(true); UI.view='home'; render(); window.scrollTo(0,0); toast(USE_RDS&&AUTH.user?'준비 끝! 가게 정보를 내 계정에 저장했어요':'준비 끝! 오늘 찍은 사진이나 추천 주제로 첫 글을 만들어 보세요'); break;
    case 'fieldChip': { const k=b.dataset.k; const r=IND[S.profile.industry].req.find(x=>x.k===k); S.profile.fields=S.profile.fields||{}; if(r.type==='one'){S.profile.fields[k]=S.profile.fields[k]===v?'':v;} else {const a=S.profile.fields[k]||[]; S.profile.fields[k]=a.includes(v)?a.filter(x=>x!==v):a.concat([v]);} S.example=false; persist(); render(); break; }
    case 'strEx': { const el=$('#strNew'); if(el){el.value=v; el.focus(); toast('우리 가게에 맞게 고친 뒤 [추가]를 누르세요');} break; }
    case 'tglAud': { const f=UI.flow; f.aud=f.aud||[]; f.aud=f.aud.includes(v)?f.aud.filter(x=>x!==v):f.aud.concat([v]); S.lastAud=f.aud.slice(); persistFlow(); render(); break; }
    case 'tglWhy': { const f=UI.flow; f.why=f.why||[]; f.why=f.why.includes(v)?f.why.filter(x=>x!==v):f.why.concat([v]); persistFlow(); render(); break; }
    case 'ackPhoto': UI.flow.photoAck=true; render(); break;
    case 'hideGuide': S.guideHidden=true; persist(); render(); break;
    case 'showGuide': S.guideHidden=false; persist(); render(); break;
    case 'textMat': UI.modal='text'; render(); setTimeout(()=>{const t=$('#tmText');t&&t.focus();},0); break;
    case 'saveText': { const t=$('#tmText').value; UI.modal=null; await ingestText(t); toast('자료함에 넣었어요. 정리할게요'); break; }
    case 'closeModal': UI.modal=null; UI.delAsk=null; UI.editId=null; UI.editMenus=null; UI.editDraft=null; if(UI.flow&&UI.flow.stage==='input')setPhotoFromMats(UI.flow); render();void preparePhoto();break;
    case 'filter': UI.filter=v; render(); break;
    case 'editMat': { const m=M[v]; if(!m||m.status==='pending')break; UI.editId=v; UI.editMenus=(m.menu||[]).slice(); UI.editDraft=null; UI.modal='editMat'; render(); setTimeout(()=>{const el=$('#emSummary');el&&el.focus();},0); break; }
    case 'editMatMenu': { const a=UI.editMenus||[]; UI.editMenus=a.includes(v)?a.filter(x=>x!==v):a.concat([v]); UI.editDraft=snapEditDraft(); render(); break; }
    case 'saveEditMat': { const m=M[UI.editId]; if(!m)break; const kind=($('#emKind')||{}).value||m.kind; const summary=((($('#emSummary')||{}).value)||'').trim(); if(!summary){toast('설명을 적어주세요');break;} const body=((($('#emText')||{}).value)||'').trim(); if(editMatNeedsText(kind)&&!body){toast(`${kind} 내용을 적어주세요`); const t=$('#emText'); t&&t.focus(); break;} m.kind=KINDS.includes(kind)?kind:(m.kind||'메뉴'); m.summary=summary.slice(0,80); m.tags=(((($('#emTags')||{}).value)||'').split(/[,，、]/).map(s=>s.trim()).filter(Boolean).slice(0,6)); m.menu=(UI.editMenus||[]).filter(n=>S.profile.menu.some(x=>x.name===n)); const ends=(($('#emEnds')||{}).value)||''; m.ends=ends||null; if(editMatNeedsText(kind))m.text=body.slice(0,3000); else if($('#emText'))m.text=($('#emText').value||'').slice(0,3000); if(m.status==='manual'||m.status==='error')m.status='ready'; await saveMat(m); UI.modal=null; UI.editId=null; UI.editMenus=null; UI.editDraft=null; render(); toast(USE_RDS&&AUTH.user?'자료를 수정했어요. 내 계정에도 저장돼요':'자료를 수정했어요'); break; }
    case 'pin': { const m=M[v]; m.pinned=!m.pinned; if(m.pinned)m.excluded=false; saveMat(m); render(); toast(m.pinned?'이 자료를 먼저 골라요':'고정을 풀었어요'); break; }
    case 'excl': { const m=M[v]; m.excluded=!m.excluded; if(m.excluded)m.pinned=false; saveMat(m); render(); break; }
    case 'unarchive': { const m=M[v]; if(!m) break; const ends=m.ends; m.archived=false; m.lastUsed=Date.now(); if(m.ends&&new Date(m.ends).getTime()<Date.now())m.ends=null; saveMat(m); UI.modal=null; render(); toast('자료함으로 꺼냈어요',()=>{m.archived=true;m.ends=ends;saveMat(m);render();}); break; }
    case 'delMat': UI.delAsk=v; UI.libMore=null; UI.modal='delMat'; render(); break;
    case 'confirmDelMat': { const id=UI.delAsk; if(!id||(!M[id]&&!AUTH.user)){UI.modal=null; UI.delAsk=null; render(); break;} UI.modal=null; UI.delAsk=null; const deleted=await deleteMat(id); render(); if(deleted)toast(USE_RDS&&AUTH.user?'자료를 지웠어요. 내 계정에서도 지워져요':'자료를 지웠어요'); break; }
    case 'saveStore': { const ok=await persist(true); toast(ok===false?'클라우드 저장에 실패했어요':'가게 정보를 저장했어요'); break; }
    case 'tone': S.profile.tone=v; persist(); render(); break;
    case 'addMenu': { const n=$('#mName').value.trim(),pr=parseMenuPrice($('#mPrice').value); if(!n||pr===null){toast('메뉴 이름과 올바른 원 단위 가격을 적어주세요');break;} S.profile.menu=applyMenuImport(S.profile.menu,[{name:n,price:String(pr),ok:true}]).menu; S.example=false; persist(true); render(); break; }
    case 'delMenu': S.profile.menu.splice(Number(b.dataset.i),1); persist(); render(); break;
    case 'menuPhoto': openPicker($('#fileMenu')); break;
    case 'menuRetry': await readMenuPhoto(); break;
    case 'menuStop': stopMenuImport();render();break;
    case 'menuApply': {try{const result=applyMenuImport(S.profile.menu,UI.menuReview||[]);S.profile.menu=result.menu;S.example=false;clearMenuImport();persist();render();toast(`${result.added}개 메뉴를 추가하고 ${result.updated}개 가격을 갱신했어요`);}catch(err){UI.menuError=err.message;render();}break;}
    case 'menuCancel': clearMenuImport(); render(); break;
    case 'editStr': UI.storeEdit={i:Number(b.dataset.i)}; render(); { const se=$('#strEdit'); if(se)se.focus(); } break;
    case 'cancelEdit': UI.storeEdit=null; render(); break;
    case 'saveStr': { const t=$('#strEdit').value.trim(); if(t){S.profile.strengths[Number(b.dataset.i)]=t;persist(true);} UI.storeEdit=null; render(); toast(USE_RDS&&AUTH.user?'저장했어요. 내 계정에도 저장돼요':'저장했어요. 다음 글부터 반영돼요'); break; }
    case 'delStr': S.profile.strengths.splice(Number(b.dataset.i),1); persist(true); render(); break;
    case 'addStr': { const t=$('#strNew').value.trim(); if(!t)break; S.profile.strengths.push(t); persist(true); render(); break; }
    case 'delBan': S.profile.banned.splice(Number(b.dataset.i),1); persist(); markV2StoreSave(); render(); break;
    case 'addBan': { const t=$('#banNew').value.trim(); if(!t)break; S.profile.banned.push(t); persist(); markV2StoreSave(); render(); break; }
    case 'delStory': S.stories.splice(Number(b.dataset.i),1); persist(); markV2StoreSave(); render(); break;
    case 'autoPick': { const f=UI.flow; if(!f.topic.trim()){toast('주제를 먼저 적어주세요');break;} b.disabled=true; f.mats=await selectMaterials(f.topic,f.kind); setPhotoFromMats(f); render(); toast(f.mats.length?`자료 ${f.mats.length}개를 골랐어요`:'맞는 자료가 없어요. 사진을 올려주세요'); break; }
    case 'openPicker': UI.modal='picker'; render(); break;
    case 'togglePick': { const f=UI.flow; const i=f.mats.indexOf(v); if(i>=0)f.mats.splice(i,1); else {if(M[v]?.src==='photo'&&M[v]?.thumb&&selectedPhotoMats(f).length>=MAX_PROMOTION_PHOTOS){toast(`사진은 최대 ${MAX_PROMOTION_PHOTOS}장까지 선택할 수 있어요.`);break;}f.mats.push(v);} savePhotoSelection(f); render(); if(useCreateV2()&&f.stage==='input') void preparePhoto(f); break; }
    case 'pickDone': { const f=UI.flow; UI.modal=null; setPhotoFromMats(f); if(f.photoMat)rememberCover(f.photoMat); if(f.stage==='review'){await doGenerate();} else {render();void preparePhoto(f);} break; }
    case 'pickPhotoOnly': { UI.modal=null; setPhotoFromMats(UI.flow); render();void preparePhoto(); break; }
    case 'unuse': { const f=UI.flow; f.mats=f.mats.filter(x=>x!==v); savePhotoSelection(f); render();void preparePhoto(f);break; }
    case 'generate': await doGenerate(); break;
    case 'generateExample': await doGenerate(true); break;
    case 'cancelGeneration': generationGate.cancel();uploadVersion++;UI.flow.stage='input';UI.flow.generateError='';render();break;
    case 'approvePhotoFaces': selectedPhotoMats(UI.flow).filter(m=>m.faces).forEach(m=>{m.faceApproved=true;m.excluded=false;saveMat(m);S.inbox=S.inbox.filter(x=>!(x.type==='face'&&x.mat===m.id));});UI.flow.generateError='';persist();render();break;
    case 'copyDraft': {const d=UI.flow.drafts[UI.flow.tab];try{await navigator.clipboard.writeText((d.title?d.title+'\n\n':'')+d.body);toast('홍보 글을 복사했어요. SNS에 붙여넣으세요.');}catch(_){toast('복사가 허용되지 않았어요. 본문을 선택해 복사해 주세요.');}break;}
    case 'backInput': UI.flow.stage='input'; UI.flow.createStep=2; persistFlow(); render(); break;
    case 'createStep': { const n=Number(v); if(!UI.flow||UI.flow.stage!=='review'||![2,3,4].includes(n)) break; const prev=UI.flow.createStep; UI.flow.createStep=n; if(n===2&&UI.flow.tab==='shorts')UI.flow.tab='blog'; if(n===3){UI.flow.tab='shorts'; if(prev===4){UI.v2ShortsUser=true;UI.v2Shorts='image';} else {UI.v2ShortsUser=false;UI.v2Shorts='type';}} if(n===4){UI.v2Sheet=null;UI.flow.tab=UI.flow.selected.find(c=>OFFICIAL_PLATFORM[c])||'insta';} persistFlow(); render(); window.scrollTo(0,0); break; }
    case 'saveDraft': { const ok=await persistFlow(true); if(!exampleMode) UI.v2Save=ok===false?'error':'saved'; if(useCreateV2()&&UI.flow&&UI.flow.stage==='review'&&flowCreateStep(UI.flow)===2){if(!exampleMode)paintV2Save(v2SaveLabel());const retry=document.getElementById('mj-v2-retry');if(retry)retry.hidden=exampleMode||ok!==false;if(ok===false&&!exampleMode)toast('저장하지 못했어요. 다시 시도해 주세요.');break;} toast('이 채널 글을 저장했어요.'); break; }
    case 'v2Menu': UI.v2Menu=!UI.v2Menu; render(); break;
    case 'v2Edit': UI.v2Edit=true; render(); setTimeout(()=>{const n=document.getElementById('dBody');if(n){n.focus();}},0); break;
    case 'v2Close': UI.v2Edit=false; render(); break;
    case 'v2SheetClose': UI.v2Sheet=null; render(); break;
    case 'v2Channel': UI.v2Sheet=v; UI.v2ShortsUser=true; if(UI.flow)UI.flow.tab=v; render(); break;
    case 'v2PickFile': {
      const f=UI.flow; if(!f) break;
      if(!f.officialMediaCache) f.officialMediaCache={flowId:(window.crypto&&crypto.randomUUID?crypto.randomUUID():'flow-'+Date.now()),platforms:{}};
      f.officialMediaCache.platforms=f.officialMediaCache.platforms||{};
      f.officialMediaCache.platforms.youtube=Object.assign({}, f.officialMediaCache.platforms.youtube, {mode:'file'});
      preferOfficialMedia('youtube','file');
      UI.v2Sheet='shorts'; UI.v2ShortsUser=true; f.tab='shorts'; render(); break;
    }
    case 'v2Copy': {
      const d=UI.flow&&UI.flow.drafts&&UI.flow.drafts.blog;
      const text=d?(v==='title'?d.title:d.body):'';
      try{await navigator.clipboard.writeText(text||'');toast(v==='title'?'제목을 복사했어요':'본문을 복사했어요');}
      catch(_){toast('복사가 막혀 있어요. 글을 길게 눌러 복사해 주세요');}
      break;
    }
    case 'v2SavePhoto': await saveV2Photo(v); break;
    case 'v2BlogPosted': {
      const f=UI.flow; if(!f) break;
      f.blogHandPosted=true;
      if(!(exampleMode||UI.v2Preview)) rememberHandBlog(f);
      toast('직접 올렸어요로 표시했어요');
      render();
      break;
    }
    case 'v2Shorts': UI.v2ShortsUser=true; if(UI.flow&&v==='use') UI.flow.shortsChosen=true; if(UI.flow&&v==='image') UI.flow.shortsChosen=false; UI.v2Shorts=v==='use'?'image':(v||'type'); if(v==='making'){clearTimeout(UI.v2ShortsT);UI.v2ExampleArmed=false;UI.v2ExampleDone=false;UI.v2ExampleStage='';} else {clearTimeout(UI.v2ShortsT);UI.v2ExampleArmed=false;} render(); break;
    case 'v2Prep': UI.v2Prep=v==='idea'?'idea':'photo'; UI.v2Detail=false; render(); if(UI.v2Prep==='idea') void preparePhoto(); break;
    case 'v2Detail': UI.v2Detail=!UI.v2Detail; render(); break;
    case 'v2Note': UI.v2Note=!UI.v2Note; render(); break;
    case 'approveFace': { const m=M[v]; if(!m) break; m.faceApproved=true; m.excluded=false; saveMat(m); S.inbox=(S.inbox||[]).filter(x=>!(x.type==='face'&&x.mat===m.id)); persist(); render(); break; }
    case 'v2Retry': toast(exampleMode||UI.v2Preview?'예시 가게에서는 실제로 올라가지 않아요.':'이 채널은 올리기 화면에서 다시 보낼 수 있어요.'); break;
    case 'v2Resume': {
      UI.modal=null;
      if(v==='restart'){resetCreateFlow();break;}
      UI.view='create'; render(); window.scrollTo(0,0); break;
    }
    case 'resetCreate': if(!window.confirm('작성 중인 사진, 글, 쇼츠를 모두 지우고 1단계부터 다시 할까요?')) break; resetCreateFlow(); break;
    case 'tab': UI.flow.tab=v; persistFlow(); render(); break;
    case 'toggleSel': toggleSel(v); break;
    case 'rw': await doRewrite(v); break;
    case 'restore': { const f=UI.flow; f.drafts[f.tab]=JSON.parse(JSON.stringify(f.orig[f.tab])); render(); break; }
    case 'when': { const f=UI.flow; f.whenMode=v; f.when=v==='now'?Date.now():v==='rec'?f.recAt:f.recAt+DAY; const back=(f.paceDropped||[]).filter(c=>!paceBlocked(c,f.when)); back.forEach(c=>{if(!f.selected.includes(c))f.selected.push(c);}); f.paceDropped=(f.paceDropped||[]).filter(c=>!back.includes(c)); if(back.length)toast(`${back.map(c=>CHMAP[c].name).join('·')}도 다시 넣었어요`); render(); break; }
    case 'goTodo': goTodo(); break;
    case 'statusDay': UI.statusDay=v||null; render(); break;
    case 'openPost': UI.modal='post'; UI.postId=v; UI.postTab=null; UI.postEditing=false; UI.postDraft=null; render(); break;
    case 'postTab': if(UI.postEditing) syncPostEdit(); UI.postTab=v; render(); break;
    case 'copyPost': { const p=S.posts.find(x=>x.id===UI.postId); const d=p&&v&&p.drafts[v]; if(!d)break; try{await navigator.clipboard.writeText((d.title?d.title+'\n\n':'')+d.body);toast('복사했어요');}catch(_){toast('복사가 막혀 있어요. 글을 길게 눌러 복사해 주세요');} break; }
    case 'reusePost': { const p=S.posts.find(x=>x.id===UI.postId); if(!p)break; if(blockNewPost()) break; UI.modal=null; UI.flow=newFlow(p.topic,(p.mats||[]).filter(id=>M[id])); setPhotoFromMats(UI.flow); UI.view='create'; render(); window.scrollTo(0,0); break; }
    case 'editPost': { const p=S.posts.find(x=>x.id===UI.postId); if(!p||p.example)break; const msg=editLimitMessage(p); if(msg){toast(msg);break;} UI.postEditing=true; UI.postDraft=JSON.parse(JSON.stringify(p.drafts||{})); render(); break; }
    case 'cancelPostEdit': UI.postEditing=false; UI.postDraft=null; render(); break;
    case 'savePostEdit': { await savePostEdit(); break; }
    case 'delPost': if(UI.delPostAsk!==UI.postId){UI.delPostAsk=UI.postId;toast('한 번 더 누르면 기록을 지워요 (채널에 올라간 글은 그대로예요)');setTimeout(()=>UI.delPostAsk=null,3000);break;} S.posts=S.posts.filter(x=>x.id!==UI.postId); UI.modal=null; await persist(true); render(); toast(USE_RDS&&AUTH.user?'기록을 지웠어요. 내 계정에서도 지워져요':'기록을 지웠어요'); break;
    case 'fixReplace': case 'fixDrop': { const f=UI.flow; const t=todos(f).find(x=>x.id===v); if(t){applyFix(f.drafts[t.ch],t.pb,a==='fixReplace'?'replace':'drop'); toast('고쳤어요');} render(); break; }
    case 'dropPhotoCh': { const f=UI.flow; f.selected=f.selected.filter(c=>!CHMAP[c].photo); toast('사진 없이 되는 채널만 남겼어요'); render(); break; }
    case 'approve':
      if(useCreateV2()&&UI.flow&&UI.flow.selected.includes('shorts')&&!youtubeAnswered(UI.flow)){UI.v2Sheet='shorts';UI.v2ShortsUser=true;UI.flow.tab='shorts';UI.v2Focus='yt-questions';render();break;}
      await doApprove(); break;
    case 'v2PublishOne':
      if(exampleMode||UI.v2Preview){toast('예시 가게에서는 실제로 올라가지 않아요.');break;}
      if(v==='blog'){recordSeparateBlog(UI.flow);toast('네이버 블로그는 별도 발행 경로로 등록했어요.');break;}
      if(v==='shorts'&&!youtubeAnswered(UI.flow)){UI.v2Sheet='shorts';UI.v2Focus='yt-questions';render();break;}
      if(OFFICIAL_PLATFORM[v]){try{await publishOfficialSelected([OFFICIAL_PLATFORM[v]]);}catch(e){toast(e?.message||'SNS 연결과 게시 설정을 확인해 주세요.');}}
      break;
    case 'backChannels': {
      const f=UI.flow;
      if(!f||f.stage!=='done') break;
      clearTimeout(uploadTimer);
      f.stage='review';
      f.createStep=4;
      f.uploadStep=null;
      render();
      window.scrollTo(0,0);
      break;
    }
    case 'newPost': if(blockNewPost()) break; UI.flow=createFlow(); S.draftFlow=null; persist(); render(); break;
    case 'copy': { const p=S.posts.find(x=>x.id===b.dataset.p); const d=p&&p.drafts[b.dataset.c==='place'?'blog':b.dataset.c]; if(!d)break; try{await navigator.clipboard.writeText((d.title?d.title+'\n\n':'')+d.body);toast('글을 복사했어요. 앱에 붙여넣고 사진을 넣어주세요');}catch(_){toast('복사가 막혀 있어요. 글을 길게 눌러 복사해 주세요');} break; }
    case 'retry': { const p=S.posts.find(x=>x.id===b.dataset.p); if(p){p.status[b.dataset.c]={state:'done',text:'서버에서 올렸어요'};await persist(true);render();toast(USE_RDS&&AUTH.user?'서버로 다시 보냈어요. 내 계정에도 저장돼요':'서버로 다시 보냈어요 (시연)');} break; }
    case 'authEye': { const input=document.getElementById(v); if(input) input.type=input.type==='password'?'text':'password'; break; }
    case 'v2PassOpen': UI.v2PassOpen=!UI.v2PassOpen; render(); break;
    case 'v2BlogCopyOpen': { const p=S.posts.find(x=>x.id===(b.dataset.p||UI.postId)); const d=p&&p.drafts&&p.drafts.blog; if(!d)break; try{await navigator.clipboard.writeText((d.title?d.title+'\n\n':'')+d.body);toast('블로그 글을 복사했어요. 네이버에 붙여 넣어 주세요');}catch(_){toast('복사가 막혀 있어요. 글을 길게 눌러 복사해 주세요');} window.open('https://blog.naver.com/GoBlogWrite.naver','_blank','noopener'); break; }
    case 'markDone': { const p=S.posts.find(x=>x.id===b.dataset.p); if(p){p.status[b.dataset.c]=useCreateV2()&&b.dataset.c==='blog'?{state:'done',text:'직접 올렸어요',hand:true}:{state:'done',text:'사장님이 올렸어요'};await persist(true);render();toast(USE_RDS&&AUTH.user?'완료로 표시했어요. 내 계정에도 저장돼요':'완료로 표시했어요');} break; }
    case 'savePs': { const dir=Number(($('#psDir').value||'').replace(/[^\d]/g,'')),call=Number(($('#psCall').value||'').replace(/[^\d]/g,'')); if(!$('#psDir').value&&!$('#psCall').value){toast('숫자를 적어주세요');break;} const d=new Date(); S.placeStats.push({week:(d.getMonth()+1)+'월 '+Math.ceil(d.getDate()/7)+'주',dir,call,posts:weekPosts().length,at:Date.now()}); UI.v2PlaceSheet=false; await persist(true); render(); toast(USE_RDS&&AUTH.user?'플레이스 기록을 저장했어요. 내 계정에도 저장돼요':'기록했어요'); break; }
    case 'pc': { S.pcOn=!S.pcOn; let n=0; if(S.pcOn){S.posts.forEach(p=>{if(p.status.blog&&p.status.blog.state==='wait'){p.status.blog={state:'done',text:'서버에서 올렸어요'};n++;}});} await persist(true); render(); if(n)toast(USE_RDS&&AUTH.user?`기다리던 블로그 글 ${n}개를 올렸어요. 내 계정에도 저장돼요`:`기다리던 블로그 글 ${n}개를 올렸어요 (시연)`); else toast(USE_RDS&&AUTH.user?(S.pcOn?'발행 켜짐 · 내 계정에 저장돼요':'발행 꺼짐 · 내 계정에 저장돼요'):(S.pcOn?'시연: 발행 켜짐':'시연: 발행 꺼짐')); break; }
    case 'openChannelCred': openChannelCred(v); break;
    case 'saveChannelCred': {
      const id=UI.channelCredId; if(!CHMAP[id])break;
      const login=((($('#chLogin')||{}).value)||'').trim();
      const password=((($('#chPass')||{}).value)||'');
      const saved=channelCredOf(id);
      if(!login){UI.channelCredErr='아이디를 입력해 주세요';render();break;}
      if(!saved&&!password){UI.channelCredErr='비밀번호를 입력해 주세요';render();break;}
      b.disabled=true;
      try{
        const {res,data}=await apiFetch('/api/channels/credentials',{method:'PUT',body:JSON.stringify({channel:id,loginId:login,password})});
        if(!res.ok||!data||!data.ok){UI.channelCredErr=(data&&data.error)||'채널 계정을 저장하지 못했어요';b.disabled=false;render();break;}
        UI.channelCreds=UI.channelCreds||{}; UI.channelCreds[id]=data.channel; S.conn[id]=true; UI.modal=null; UI.channelCredErr='';
        await persist(true); render(); toast('채널 계정을 암호화해서 저장했어요');
      }catch(_){UI.channelCredErr='서버에 연결하지 못했어요';b.disabled=false;render();}
      break;
    }
    case 'resetChannelCred': {
      const id=UI.channelCredId; if(!CHMAP[id]||!channelCredOf(id))break;
      if(!UI.channelCredResetAsk){UI.channelCredResetAsk=true;render();break;}
      b.disabled=true;
      try{
        const {res,data}=await apiFetch('/api/channels/credentials',{method:'DELETE',body:JSON.stringify({channel:id})});
        if(!res.ok||!data||!data.ok){UI.channelCredErr=(data&&data.error)||'채널 계정을 지우지 못했어요';UI.channelCredResetAsk=false;b.disabled=false;render();break;}
        if(UI.channelCreds) delete UI.channelCreds[id]; S.conn[id]=false; UI.modal=null; UI.channelCredResetAsk=false;
        await persist(true); render(); toast('채널 아이디와 비밀번호를 지웠어요');
      }catch(_){UI.channelCredErr='서버에 연결하지 못했어요';UI.channelCredResetAsk=false;b.disabled=false;render();}
      break;
    }
    case 'audit': S.shortsAudited=!S.shortsAudited; persist(); render(); break;
  }
});
function goTodo(){const el=document.getElementById('todo');if(el){el.scrollIntoView({behavior:'smooth',block:'start'});el.animate&&el.animate([{boxShadow:'0 0 0 0 rgba(11,110,138,.5)'},{boxShadow:'0 0 0 10px rgba(11,110,138,0)'}],{duration:900});}}
function resolveInbox(id,yes){
  const it=S.inbox.find(x=>x.id===id);if(!it)return;const m=M[it.mat];
  const snap={item:JSON.parse(JSON.stringify(it)),menu:JSON.parse(JSON.stringify(S.profile.menu||[])),mat:m?{ends:m.ends,kind:m.kind,excluded:m.excluded,faces:m.faces,faceApproved:m.faceApproved}:null,matId:m&&m.id};
  if(yes){
    if(it.type==='priceChange'){const cur=S.profile.menu.find(x=>x.name===it.item);if(cur)cur.price=it.to;}
    if(it.type==='menuNew'){S.profile.menu.push({name:it.item,price:it.to});}
    if(it.type==='event'&&m){const el=document.getElementById('ev'+id);const ends=el&&el.value?el.value:(it.ends||'');m.ends=ends||null;m.kind='이벤트';if(!m.ends){toast('끝나는 날을 넣어야 끝난 이벤트를 홍보하지 않아요');return;}saveMat(m);}
    if(it.type==='face'&&m){m.excluded=false;m.faces=true;m.faceApproved=true;saveMat(m);}
  } else {
    if(it.type==='face'&&m){m.excluded=true;saveMat(m);}
  }
  S.inbox=S.inbox.filter(x=>x.id!==id);persist();render();
  if(it.type!=='face') toast('확인했어요',()=>{S.inbox.unshift(snap.item);S.profile.menu=snap.menu;const back=snap.matId&&M[snap.matId];if(back&&snap.mat){back.ends=snap.mat.ends;back.kind=snap.mat.kind;back.excluded=snap.mat.excluded;back.faces=snap.mat.faces;back.faceApproved=snap.mat.faceApproved;saveMat(back);}persist();render();});
}
function postEditBox(p,t,d){
  if(!(USE_RDS&&AUTH.user)||p.example) return '';
  const used=editCountOf(p), limit=QUOTA?QUOTA.editLimit:3, left=Math.max(0,limit-used);
  if(!UI.postEditing) return `<div class="row"><button class="btn" data-act="editPost" ${left<=0?'disabled':''}>글 수정 ${used}/${limit}</button>${left<=0?`<span class="xs muted">수정 횟수를 모두 썼어요</span>`:''}</div>`;
  const draft=(UI.postDraft&&t&&UI.postDraft[t])||d||{title:'',body:''};
  const showTitle=t&&CHMAP[t]&&CHMAP[t].title;
  return `<div class="stack"><span class="small">남은 수정 ${left}회. 저장할 때 1회가 줄어요.</span>
    ${showTitle?`<label class="lbl" for="peTitle">제목</label><input id="peTitle" class="inp" value="${esc(draft.title||'')}">`:''}
    <label class="lbl" for="peBody">본문</label><textarea id="peBody" class="inp" rows="8">${esc(draft.body||'')}</textarea>
    <div class="row"><button class="btn ghost" data-act="cancelPostEdit">취소</button><button class="btn primary" data-act="savePostEdit">수정 저장</button></div></div>`;
}
function syncPostEdit(){
  if(!UI.postEditing||!UI.postDraft) return;
  const p=S.posts.find(x=>x.id===UI.postId); if(!p) return;
  const chs=(p.channels||[]).filter(c=>DRAFT_CH.includes(c)&&c!=='place'&&p.drafts&&p.drafts[c]&&p.drafts[c].body);
  const tab=chs.includes(UI.postTab)?UI.postTab:chs[0];
  if(!tab) return;
  const cur=UI.postDraft[tab]||{title:'',body:''};
  const title=$('#peTitle'), body=$('#peBody');
  UI.postDraft[tab]={title:title?title.value:(cur.title||''), body:body?body.value:(cur.body||'')};
}
async function savePostEdit(){
  const p=S.posts.find(x=>x.id===UI.postId); if(!p) return;
  syncPostEdit();
  const msg=editLimitMessage(p); if(msg){toast(msg);return;}
  const before=JSON.stringify(p.drafts||{});
  const after=JSON.stringify(UI.postDraft||{});
  if(before===after){toast('바꾼 내용이 없어요');return;}
  const backup=p.drafts, backupCount=p.editCount||0;
  p.drafts=JSON.parse(after);
  p.edited=true;
  p.editCount=editCountOf(p)+1;
  const saved=await persist(true);
  if(saved===false){
    p.drafts=backup; p.editCount=backupCount;
    try{localStorage.setItem('gk2-state',JSON.stringify(S));}catch(_){}
    render();
    return;
  }
  UI.postEditing=false; UI.postDraft=null;
  await loadQuota();
  render();
  toast(USE_RDS&&AUTH.user?'글을 수정했어요. 내 계정에도 저장돼요':'글을 수정했어요');
}
async function startFromTopic(t){
  if(blockNewPost()) return;
  const f=newFlow(t.title,(t.matIds||[]).filter(id=>M[id]&&usable(M[id])),t.kind);
  UI.flow=f;UI.view='create';
  if(useCreateV2()) UI.v2Prep='idea';
  if(f.mats.length<3){const more=await selectMaterials(t.title,t.kind);more.forEach(id=>{if(!f.mats.includes(id)&&f.mats.length<5)f.mats.push(id);});}
  setPhotoFromMats(f);
  f.fromTopic=true;
  render();window.scrollTo(0,0);
  void preparePhoto(f);
}
async function doTopics(btn){
  if(!cap.sample){toast('AI가 꺼져 있어 기본 제안을 보여드려요');return;}
  btn.disabled=true;btn.textContent='고르는 중…';
  try{const list=await aiTopics();S.topics={date:today(),list};await persist(true);toast(USE_RDS&&AUTH.user?'맞춤 추천을 저장했어요. 내 계정에도 저장돼요':'맞춤 추천을 골랐어요');}
  catch(e){toast(e&&e.code==='rate_limited'?'잠시 후 다시 눌러주세요':'추천을 못 받았어요. 기본 제안을 보여드려요');}
  render();
}
function stopGenerate(f,message){
  f.generateError=message;
  f.stage='input';
  toast(message);
  render();
  const alert=document.querySelector('[role="alert"]');
  if(alert) alert.scrollIntoView({behavior:'smooth',block:'center'});
}
async function doGenerate(exampleOnly=false){
  if(exampleMode) exampleOnly=true;
  const blocked=freeCreateLimitMessage()||createLimitMessage(); if(blocked){toast(blocked);return;}
  const f=UI.flow;if(!f||(f.job&&generationGate.isCurrent(f.job)))return;
  if(!canGenerate(f)){toast('사진을 올리거나 주제를 적어주세요.');return;}
  f.generateError='';
  if(!exampleOnly&&!guestMode&&!shopHasIndustry()){stopGenerate(f,'업종을 먼저 골라주세요.');return;}
  if(!exampleOnly&&!guestMode&&!promotionBasicsReady()){stopGenerate(f,'가게 이름과 동네를 먼저 적어주세요.');return;}
  cancelPhotoPreparation();
  const job=generationGate.start();f.job=job;
  const current=()=>generationGate.isCurrent(job)&&UI.flow===f&&UI.view==='create';
  try{
    f.stage='gen';f.genMsg='진행 중';render();await paintSoon();
    if(!current())return;
    if(!exampleOnly&&UI.aiLoading){f.genMsg='AI 연결을 확인하고 있어요';render();try{await refreshAi();}catch(_){}}
    if(!current())return;
    if(!exampleOnly&&!devWithoutAi()&&UI.aiProvider==='off'&&UI.aiStatus)applyAiProvider(resolveAiProvider(UI.aiStatus,null));
    const aiUnavailable=!exampleOnly&&(devWithoutAi()||!cap.sample);
    const photos=selectedPhotoMats(f),blockedPhoto=photos.find(m=>m.archived||m.excluded||(m.faces&&!m.faceApproved)||(m.storePhoto===false&&!(f.photoAck&&m.id===f.photoMat)));
    if(!exampleOnly&&!aiUnavailable&&blockedPhoto){stopGenerate(f,blockedPhoto.faces&&!blockedPhoto.faceApproved?'사진 속 사람의 동의를 확인하거나 해당 사진을 빼주세요.':'선택한 사진 중 홍보에 사용할 수 없는 자료가 있어요. 가게 사진으로 바꿔주세요.');return;}
    const pm=M[f.photoMat],qs=flowQuestions(f);f.qa=[];Object.entries(f.answers||{}).forEach(([i,a])=>{if(a&&a.trim()&&qs[i]){f.qa.push({q:qs[i],a:a.trim()});if(!S.stories.some(x=>x.a===a.trim()))S.stories.push({q:qs[i],a:a.trim(),at:Date.now()});}});if(f.qa.length)persist();
    const sample=cap.sample,provider=UI.aiProvider;
    f.stage='gen';f.genMsg=photos.length?(guestMode?'사진을 읽어 SNS를 만들고 있어요':'사진과 기본 정보를 함께 읽어 SNS를 만들고 있어요'):'채널별로 글을 쓰고 있어요';render();window.scrollTo(0,0);
    let r;
    if(exampleMode){
      await new Promise(resolve=>setTimeout(resolve,2200));
      if(!current())return;
      f.topic=f.topic||'우리 가게 소개';
      const menu=S.profile.menu[0]||{};
      r=exampleDrafts({name:S.profile.name,area:S.profile.area,hours:S.profile.hours,menuName:menu.name||'',price:Number(menu.price)||0,strength:S.profile.strengths[0]||'',story:(S.stories[0]&&S.stories[0].a)||'',topic:f.topic,note:f.note||'',photo:(M[f.photoMat]&&M[f.photoMat].summary)||''});
    }else if(exampleOnly||aiUnavailable){f.topic=f.topic||'우리 가게 소개';r=fallbackDrafts(f);}
    else if(photos.length){
      const prompt=buildPhotoPromotionPrompt({storeInfo:profileText(),topic:f.topic,note:[f.note,...f.qa.map(x=>x.a)].filter(Boolean).join('\n'),audience:f.aud||[],reason:[...(f.why||[]),f.whyDetail].filter(Boolean).join(' · '),materials:matsText(f.mats.filter(id=>!photos.some(m=>m.id===id))),stories:S.stories.map(s=>s.a),photoCount:photos.length});
      const images=await Promise.all(photos.map(m=>photoBlob(m.thumb)));if(!current())return;
      const result=await sample.json(prompt,{task:'photoPromotion',modelTier:'default',images,signal:job.signal});if(!current())return;
      result.photos.forEach(info=>{const m=photos[info.index];Object.assign(m,{summary:info.summary,kind:info.kind,storePhoto:info.storePhoto,faces:info.faces,menu:info.menu.filter(n=>S.profile.menu.some(x=>x.name===n)),status:'ready',analysisOwner:null});if(m.faces&&!m.faceApproved){m.excluded=true;addInbox({type:'face',mat:m.id});}saveMat(m);});
      f.topic=f.topic.trim()||result.topic;f.topicAuto=true;
      if(photos.some(m=>(m.faces&&!m.faceApproved)||(m.storePhoto===false&&!(f.photoAck&&m.id===f.photoMat))))throw new Error('사진을 분석했어요. 얼굴 사용 동의를 확인하거나 가게와 관련된 사진으로 바꾼 뒤 다시 만들어 주세요.');
      r=formatPhotoDrafts(result.drafts);f.analyzedPhotos=photos.length;
      const quality=photoDraftQuality(r);
      if(quality.length){f.genMsg='채널별 길이·말투·방문 안내를 다듬고 있어요';render();try{r=formatPhotoDrafts(await sample.json(buildPhotoRevisionPrompt(prompt,{...result,drafts:r},quality),{task:'drafts',modelTier:'default',signal:job.signal}));}catch(e){if(e?.name==='AbortError')throw e;}if(!current())return;}
    }else{r=await aiDrafts(f,job.signal);if(!current())return;f.analyzedPhotos=0;}
    const drafts={};DRAFT_CH.forEach(c=>{const x=r[c]||{};drafts[c]={title:x.title||'',body:String(x.body||'')};});
    f.drafts=drafts;f.fellBack=exampleOnly||aiUnavailable;f.generatedBy=exampleOnly||aiUnavailable?'':PROVIDER_LABELS[provider];f.genMsg='가격·영업시간·금지 표현을 확인하고 있어요';render();
    await autoFixAll(f,false);if(!current())return;
    f.orig=JSON.parse(JSON.stringify(f.drafts));delete f.promotionImages;f.stage='review';f.createStep=2;f.tab='blog';f.startedAt=Date.now();f.generateError='';UI.aiError='';await persistFlow(true);render();window.scrollTo(0,0);if(USE_RDS&&AUTH.user&&!freeMode&&!exampleMode&&!aiUnavailable)toast('초안을 만들었어요. 내 계정에도 임시 저장돼요');
  }catch(e){
    if(!current())return;
    if(e&&['not_configured','not_granted','no_sample'].includes(e.code)){
      f.topic=f.topic||'우리 가게 소개';
      const sampleDrafts=fallbackDrafts(f),drafts={};
      DRAFT_CH.forEach(c=>{const x=sampleDrafts[c]||{};drafts[c]={title:x.title||'',body:String(x.body||'')};});
      f.drafts=drafts;f.fellBack=true;f.generatedBy='';f.generateError='';UI.aiError='';f.stage='review';f.createStep=2;f.tab='blog';f.startedAt=Date.now();
      await persistFlow(true);render();window.scrollTo(0,0);return;
    }
    f.stage='input';f.generateError=e?.message||'AI 홍보물을 만들지 못했어요. 다시 시도해 주세요.';UI.aiError=f.generateError;render();window.scrollTo(0,0);
  }finally{generationGate.finish(job);if(f.job===job)f.job=null;if(freeMode)void loadFreeQuota();}
}
async function doRewrite(kind,issues){
  const instruction={short:'핵심만 남겨 절반 길이로 줄여라',friendly:'더 친근하고 말하듯 바꿔라',detail:'이번 글 자료와 가게 이야기의 구체적인 디테일을 하나 더 넣어라'}[kind]||kind;
  const f=UI.flow,c=f.tab;
  if(useCreateV2()&&rewriteUsed(f,c)>=rewriteCap()){toast(`이 글은 ${rewriteCap()}번까지 고칠 수 있어요.`);return;}
  if(exampleMode){f.drafts[c]=exampleRewrite(kind,f.drafts[c]||{title:'',body:''});if(useCreateV2())markRewrite(f,c);render();return;}
  if(!cap.sample){toast('AI 연결이 있어야 자동으로 고쳐요. 직접 고쳐주세요');return;}
  f.busy='고치는 중…';render();
  try{const r=await aiRewrite(c,f.drafts[c],instruction,issues,f.mats);if(r&&r.body){f.drafts[c]={title:r.title!=null?r.title:f.drafts[c].title,body:r.body};contentProblems(f.drafts[c]).forEach(pb=>applyFix(f.drafts[c],pb,'replace'));if(useCreateV2())markRewrite(f,c);}}
  catch(_){toast('못 고쳤어요. 잠시 후 다시 눌러주세요');}
  f.busy=null;render();
}
function officialJobLabel(job){return ({queued:'게시 대기',publishing:'게시 중',done:'게시 완료',failed:'게시 실패',uncertain:'게시 결과 확인 필요'})[job.status]||'';}
function recordOfficialPost(f,platform,job){
  f.officialJobs=f.officialJobs||{};f.officialJobs[platform]=job;
  const label=document.querySelector(`[data-official-channel="${OFFICIAL_CHANNEL[platform]}"] [data-official-row-status]`);if(label)label.textContent=officialJobLabel(job);
  if(job.status==='done'&&job.url&&!S.posts.some(p=>p.officialJobId===job.id)){
    const channel=OFFICIAL_CHANNEL[platform],when=Date.now(),draft=f.officialReceipts?.[platform]?.draft;
    const drafts=draft?{[channel]:{title:draft.title,body:draft.text}}:JSON.parse(JSON.stringify(f.drafts));
    S.posts.push({id:'official-'+job.id,officialJobId:job.id,verified:true,topic:f.topic,when,whenMode:'now',channels:[channel],status:{[channel]:{state:'done',text:'공식 API 게시 완료',url:job.url}},drafts,mats:f.mats.slice(),edited:false,approveSec:0,caught:0,appeal:0,photoMat:f.photoMat||null,at:when});
    if(S.posts.length>40)S.posts=S.posts.slice(-40);
  }
  void persistFlow(true);
}
function rememberHandBlog(f){
  if(!f) return;
  const st={state:'done',text:'직접 올렸어요',hand:true};
  let post=(S.posts||[]).find(p=>p.flowBlog&&p.flowBlog===f.startedAt);
  if(!post){
    S.posts.push({id:'blog-'+Date.now(),topic:f.topic||'',when:Date.now(),whenMode:'now',channels:['blog'],status:{blog:st},drafts:JSON.parse(JSON.stringify(f.drafts||{})),mats:(f.mats||[]).slice(),edited:false,approveSec:0,caught:0,appeal:0,photoMat:f.photoMat||null,at:Date.now(),flowBlog:f.startedAt||Date.now()});
    if(S.posts.length>40)S.posts=S.posts.slice(-40);
  }else{
    post.status=post.status||{};
    post.status.blog=st;
    post.channels=post.channels||[];
    if(!post.channels.includes('blog')) post.channels.push('blog');
  }
  void persist(true);
}
async function saveV2Photo(index){
  const f=UI.flow;
  const src=f&&v2BlogSheet(f).photos[Number(index)];
  if(!src){toast('저장할 사진이 없어요');return;}
  const name=`blog-photo-${Number(index)+1}.jpg`;
  try{
    const res=await fetch(src);
    if(!res.ok) throw new Error('photo');
    const blob=await res.blob();
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url; a.download=name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    toast('사진을 저장했어요');
  }catch(_){
    const a=document.createElement('a');
    a.href=src; a.download=name; a.target='_blank'; a.rel='noopener noreferrer'; document.body.appendChild(a); a.click(); a.remove();
    toast('사진을 열었어요. 길게 눌러 저장해 주세요.');
  }
}
function recordSeparateBlog(f){
  if(!f)return null;
  const scheduled=!!(f.whenMode&&f.whenMode!=='now');
  const when=scheduled?f.when:Date.now();
  const st=simulateStatus('blog',scheduled?'rec':'now',when);
  if(!S.posts.some(p=>p.flowBlog&&p.flowBlog===f.startedAt)){
    S.posts.push({id:'blog-'+Date.now(),topic:f.topic,when,whenMode:scheduled?'rec':'now',channels:['blog'],status:{blog:st},drafts:JSON.parse(JSON.stringify(f.drafts||{})),mats:(f.mats||[]).slice(),edited:false,approveSec:0,caught:0,appeal:0,photoMat:f.photoMat||null,at:Date.now(),flowBlog:f.startedAt||Date.now()});
    if(S.posts.length>40)S.posts=S.posts.slice(-40);
    void persist(true);
  }
  return st;
}
async function doApprove(){
  if(exampleMode||UI.v2Preview){toast('예시 가게에서는 실제로 올라가지 않아요.');return;}
  const f=UI.flow;if(!f)return;
  const plan=approveChannelList(f.selected||[]);
  if(!plan.channels.length){toast('게시할 SNS를 선택해 주세요.');return;}
  if(plan.blog&&!useCreateV2()) recordSeparateBlog(f);
  if(!plan.official.length)return;
  if(f.officialSubmitting)return;
  f.officialSubmitting=true;
  try{await publishOfficialSelected(plan.official);}
  catch(e){toast(e?.message||'SNS 연결과 게시 설정을 확인해 주세요.');}
  finally{f.officialSubmitting=false;}
}

/* 파일 입력 */
async function onUpload(files){
  photoHold++;
  const forPost=!!UI.uploadForPost,quick=!!UI.uploadQuick;UI.uploadForPost=false;UI.uploadQuick=false;
  const images=[...files].filter(isImageFile);
  showUpload(images.length>1?`사진 ${images.length}장을 올리고 있어요`:'사진을 올리고 있어요');
  await flushUploadPaint();
  let revealed=false;
  try{
    if(!forPost){
      const ids=await ingestAny(files);
      UI.filter='전체';
      UI.photoBusy='';
      render();
      await revealUploaded([], ids);
      revealed=true;
      return;
    }
    const images=[...files].filter(isImageFile);
    if(!images.length){toast('홍보에 사용할 사진 파일을 골라주세요.');render();return;}
    const f=quick||!UI.flow?newFlow(''):UI.flow;
    const remaining=MAX_PROMOTION_PHOTOS-selectedPhotoMats(f).length;
    if(remaining<=0){toast(`사진은 최대 ${MAX_PROMOTION_PHOTOS}장까지 선택할 수 있어요. 기존 사진을 빼고 추가해 주세요.`);render();return;}
    cancelPhotoPreparation();generationGate.cancel();const version=++uploadVersion,state=S,account=AUTH.user?.id;
    UI.flow=f;f.quickPhoto=true;f.generateError='';
    if(images.length>remaining)toast(`사진은 최대 ${MAX_PROMOTION_PHOTOS}장까지 사용할 수 있어요. 먼저 고른 ${remaining}장을 추가해요.`);
    const ids=await ingestAny(images.slice(0,remaining),true);
    if(version!==uploadVersion||UI.flow!==f||S!==state||AUTH.user?.id!==account)return;
    if(!ids.length){f.stage='input';UI.view='create';f.generateError='사진을 열지 못했어요. 15MB 이하 JPG·PNG·WebP 사진을 골라주세요.';UI.photoBusy='';render();return;}
    f.mats=[...new Set([...f.mats,...ids])];setPhotoFromMats(f);f.drafts=null;f.orig=null;
    clearPhotoPreparation(f);
    UI.lastShotId=ids[0];f.stage='input';UI.view='create';rememberCover(f.photoMat);
    render();window.scrollTo(0,0);
    await waitCoverPainted();
    revealed=true;
  }finally{
    hideUpload();
    updateGenerateButton();
    photoHold--;
  }
  if(revealed&&quick)await doGenerate();
  else if(revealed&&forPost)void preparePhoto();
}
const fileLib=$('#fileLib'); if(fileLib)fileLib.multiple=true;
$('#fileLib').addEventListener('change',async e=>{const files=[...e.target.files];e.target.value='';if(!files.length){hideUpload();return;}showUpload(files.length>1?`사진 ${files.length}장을 올리고 있어요`:'사진을 올리고 있어요');await onUpload(files);});
$('#fileCam').addEventListener('change',async e=>{showUpload('사진을 올리고 있어요');const files=[...e.target.files];e.target.value='';if(files.length)await onUpload(files);else hideUpload();});
function stopMenuImport(){menuGenerationGate.cancel();UI.menuBusy=false;}
function clearMenuImport(){stopMenuImport();UI.menuReview=null;UI.menuSource=null;UI.menuProfile=null;UI.menuError='';}
async function readMenuPhoto(file){
  const job=menuGenerationGate.start(),profile=S.profile,industry=profile.industry,sample=cap.sample;
  const current=()=>menuGenerationGate.isCurrent(job)&&S.profile===profile&&S.profile.industry===industry;
  if(file){showUpload('사진을 올리고 있어요');await flushUploadPaint();}
  UI.menuProfile=profile;UI.menuBusy=true;UI.menuError='';UI.menuReview=null;if(file)UI.menuSource=null;
  try{
    if(file){
      if(!file.type.startsWith('image/')||file.size>15*1024*1024)throw new Error('15MB 이하의 메뉴판 사진을 골라주세요.');
      const url=URL.createObjectURL(file);let img;
      try{img=await loadImg(url);}catch(_){throw new Error('사진을 열지 못했어요. JPG·PNG·WebP 사진으로 다시 올려주세요.');}finally{URL.revokeObjectURL(url);}
      if(!current())return;
      let dataUrl=drawTo(img,1600).toDataURL('image/jpeg',0.85);
      if(dataUrlToBlob(dataUrl).size>2_000_000)dataUrl=drawTo(img,1280).toDataURL('image/jpeg',0.7);
      UI.menuSource={dataUrl,name:file.name};
      UI.photoBusy='';
      render();
      await revealUploaded([dataUrl]);
      hideUpload();
    }
    if(!current())return;
    if(!UI.menuSource)throw new Error('메뉴판 사진을 먼저 골라주세요.');
    if(!sample)throw new Error(UI.aiLoading?'AI 연결을 확인하고 있어요. 잠시 후 다시 읽기를 눌러주세요.':'메뉴판을 읽을 AI를 선택한 뒤 선택한 사진 다시 읽기를 눌러주세요.');
    const T=IND[industry];
    const result=await sample.json(buildMenuImportPrompt(T.sheet,T.item),{task:'menu',modelTier:'default',images:[dataUrlToBlob(UI.menuSource.dataUrl)],signal:job.signal});
    if(!current())return;
    const items=menuReviewItems(result.items);
    if(!items.length)throw new Error('사진에서 메뉴를 찾지 못했어요. 메뉴 이름과 가격이 잘 보이도록 다시 찍거나 아래에서 직접 입력해 주세요.');
    UI.menuReview=items;
  }catch(err){if(current())UI.menuError=err?.message||'메뉴판을 읽지 못했어요. AI 연결을 확인하거나 다른 사진으로 다시 시도해 주세요.';}
  finally{
    try{
      const src=UI.menuSource&&UI.menuSource.dataUrl;
      if(current()){
        UI.menuBusy=false;menuGenerationGate.finish(job);render();
        if(src){
          const img=[...document.querySelectorAll('#main img, #modal img')].find(node=>node.getAttribute('src')===src||node.src===src);
          if(!(img&&img.complete&&img.naturalWidth>0)){showUpload('사진을 올리고 있어요');await revealUploaded([src]);}
        }
      }
    }finally{hideUpload();}
  }
}
$('#fileMenu').addEventListener('change',async e=>{showUpload('사진을 올리고 있어요');const file=e.target.files&&e.target.files[0];e.target.value='';if(file)await readMenuPhoto(file);else hideUpload();});

/* 받아쓰기 */
async function toggleDict(target){
  const d=cap.dict;if(!d)return;
  if(dictTarget){const was=dictTarget;try{await d.stop();}catch(_){}if(was==='rwVoice'&&UI.voiceText){const t=UI.voiceText;UI.voiceText='';dictTarget=null;render();await doRewrite('사장님 요청: '+t);return;}dictTarget=null;render();return;}
  dictTarget=target;UI.voiceText='';
  d.start().catch(err=>{dictTarget=null;render();if(err&&err.code==='not_granted'){cap.dict=null;toast('마이크 사용이 허용되지 않았어요. 글로 적어주세요');}});
  render();
}
function onDictFinal(text){
  if(!dictTarget||!text)return;
  if(dictTarget==='rwVoice'){UI.voiceText=((UI.voiceText||'')+' '+text).trim();return;}
  if(dictTarget==='qAns'){UI.qDraft=((UI.qDraft||'')+' '+text).trim();const el=$('#qAns');if(el)el.value=UI.qDraft;return;}
  if(/^pq\d$/.test(dictTarget)&&UI.flow){const i=dictTarget.slice(2);UI.flow.answers=UI.flow.answers||{};UI.flow.answers[i]=((UI.flow.answers[i]||'')+' '+text).trim();const el=document.getElementById(dictTarget);if(el)el.value=UI.flow.answers[i];return;}
  if(dictTarget==='fNote'&&UI.flow){UI.flow.note=((UI.flow.note||'')+' '+text).trim();const el=$('#fNote');if(el)el.value=UI.flow.note;}
}
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&UI.modal){UI.modal=null;UI.delAsk=null;UI.editId=null;UI.editMenus=null;UI.editDraft=null;render();return;}
  if(e.key==='Enter'&&(UI.view==='login'||UI.view==='signup'||UI.view==='account')&&e.target&&['INPUT'].includes(e.target.tagName)){
    const act=UI.view==='login'?'doLogin':UI.view==='signup'?'doSignup':'saveAccount';
    const btn=document.querySelector(`[data-act="${act}"]`);
    if(btn&&!btn.disabled){e.preventDefault();btn.click();}
  }
});

/* =========================================================
   시작
   ========================================================= */
function fillSampleDrafts(f){
  if(!f||f.drafts) return;
  const menu=(S.profile.menu||[])[0]||{};
  const raw=exampleDrafts({name:S.profile.name,area:S.profile.area,hours:S.profile.hours,menuName:menu.name||'',price:Number(menu.price)||0,strength:(S.profile.strengths&&S.profile.strengths[0])||'',story:(S.stories[0]&&S.stories[0].a)||'',topic:f.topic||'직접 담근 유자 라떼',note:'',photo:''});
  const drafts={};
  DRAFT_CH.forEach(c=>{const x=raw[c]||{};drafts[c]={title:x.title||'',body:String(x.body||'')};});
  f.drafts=drafts;f.orig=JSON.parse(JSON.stringify(drafts));
}
function openPublishList(){
  if(devV2State(location.search,location.hostname)!=='publishList'||!useCreateV2()) return false;
  if(!UI.flow) UI.flow=createFlow('직접 담근 유자 라떼');
  const f=UI.flow;
  fillSampleDrafts(f);
  f.stage='review';f.createStep=4;f.fellBack=true;f.startedAt=f.startedAt||Date.now();
  UI.v2Sheet=null;UI.view='create';UI.modal=null;
  return true;
}
function openHandDone(){
  if(devV2State(location.search,location.hostname)!=='handDone'||!useCreateV2()) return false;
  if(!UI.flow) UI.flow=createFlow('직접 담근 유자 라떼');
  const f=UI.flow;
  fillSampleDrafts(f);
  f.stage='done';f.selected=[];f.fellBack=true;f.startedAt=f.startedAt||Date.now();
  UI.v2Sheet=null;UI.view='create';UI.modal=null;
  return true;
}
function openDevV2Preview(){
  const preview=devV2State(location.search,location.hostname);
  if(preview==='publishList') return openPublishList();
  if(preview==='handDone') return openHandDone();
  const place=preview&&useCreateV2()?devV2PreviewPlace(preview):null;
  if(!place) return false;
  UI.v2Preview=preview;
  UI.v2ShortsUser=false;
  if(!exampleMode){S=exampleState();S.seenLanding=true;M=exampleMats();S.posts=examplePosts();fixState();upgradeExampleThumbs();}
  const photos=Object.values(M).filter(m=>m&&m.src==='photo'&&m.thumb).slice(0,2);
  const topic='직접 담근 유자 라떼';
  UI.flow=newFlow(topic,photos.map(m=>m.id));
  if(!UI.flow.selected.includes('blog'))UI.flow.selected.push('blog');
  setPhotoFromMats(UI.flow);
  const menu=S.profile.menu[0]||{};
  const raw=exampleDrafts({name:S.profile.name,area:S.profile.area,hours:S.profile.hours,menuName:menu.name||'',price:Number(menu.price)||0,strength:(S.profile.strengths&&S.profile.strengths[0])||'',story:(S.stories[0]&&S.stories[0].a)||'',topic,note:'',photo:(photos[0]&&photos[0].summary)||''});
  const drafts={};
  DRAFT_CH.forEach(c=>{const x=raw[c]||{};drafts[c]={title:x.title||'',body:String(x.body||'')};});
  UI.flow.drafts=drafts;UI.flow.orig=JSON.parse(JSON.stringify(drafts));
  UI.flow.stage='review';UI.flow.fellBack=true;UI.flow.startedAt=Date.now();
  UI.flow.createStep=place.step;
  UI.v2Shorts=place.screen==='publish'?'image':place.screen;
  UI.v2Sheet=null;UI.view='create';
  return true;
}
function resumeOfficialCallback(){
  const url=new URL(window.location.href),connected=url.searchParams.get('sns_connected'),error=url.searchParams.get('sns_error');
  if(!connected&&!error)return;
  if(UI.flow?.drafts){UI.flow.stage='review';UI.flow.createStep=4;UI.flow.tab=OFFICIAL_CHANNEL[connected]||UI.flow.tab||'insta';UI.view='create';}
  else if(AUTH.user)UI.view='store';
  url.searchParams.delete('sns_connected');url.searchParams.delete('sns_error');history.replaceState(null,'',url.pathname+url.search+url.hash);
  if(error)toast(error==='access_denied'?'SNS 연결 권한을 허용하지 않았어요. 다시 연결할 수 있어요.':'SNS 연결을 완료하지 못했어요. 연결 상태를 확인하고 다시 시도해 주세요.');
}
function fixState(){if(S.profile.industry&&!IND[S.profile.industry])S.profile.industry='restaurant';S.profile.fields=S.profile.fields||{};S.profile.extra=S.profile.extra||{};S.profile.sns=Object.assign(emptySns(),S.profile.sns||{});if(S.example)S.setupDone=true;}
function upgradeExampleThumbs(){
  Object.values(M).filter(m=>m.example).forEach(m=>{const file=m.summary==='유자 라떼 한 잔, 위에 유자 슬라이스'?'yuja-latte':m.summary==='유자를 직접 썰어 설탕과 병에 담는 모습'?'yuja-preserve':m.summary==='오후 햇살이 드는 창가 2인석'?'cafe-window':null;if(file&&String(m.thumb||'').startsWith('data:')){m.thumb='/media/demo/'+file+'.png';saveMat(m);}});
}
if(freeMode){
  try{const ls=localStorage.getItem(stateKey);if(ls){const v=JSON.parse(ls);if(v&&v.profile)S=Object.assign(baseState(),v);}}catch(_){}
  S.example=false; S.accountEmail='';
  fixState();
  if(!S.profile.industryPicked){S.profile.industry='';S.profile.banned=[];}
  try{const lm=localStorage.getItem(materialsKey);if(lm)M=JSON.parse(lm)||{};}catch(_){M={};}
  applyDraftFlowFromState();
  if(!UI.flow) UI.flow=createFlow();
  else if(!UI.flow.photoMat) applyCover(UI.flow);
  openPublishList();
  openHandDone();
  if(useCreateV2()){ if(!v2DraftInProgress()) UI.view='home'; }
  else if(!UI.flow||UI.view!=='create') UI.view='create';
  UI.sampleOff=true;UI.sampleKnown=false;
  resumeOfficialCallback();render();housekeeping();render();
  refreshAi().then(()=>loadFreeQuota().then(()=>render()));
}else if(exampleMode){
  S=exampleState(); S.seenLanding=true; M=exampleMats(); S.posts=examplePosts(); seedExampleChecks();
  fixState(); upgradeExampleThumbs();
  if(!openDevV2Preview()){UI.flow=null; UI.view='home';}
  UI.sampleOff=false;
  render();
}else{
  loadSession();
  if(AUTH.user){
    S=baseState(); S.seenLanding=true; S.accountEmail=AUTH.user.email; M={};
  }else{
    try{const ls=localStorage.getItem('gk2-state');if(ls){const v=JSON.parse(ls);if(v&&v.profile)S=Object.assign(baseState(),v);}}catch(_){}
    fixState();
    try{const lm=localStorage.getItem('gk2-mats');if(lm)M=JSON.parse(lm)||{};}catch(_){M={};}
    if(S.example&&!Object.keys(M).length)M=exampleMats();
    if(S.example&&!S.posts.length)S.posts=examplePosts();
    upgradeExampleThumbs();
  }
  if(openDevV2Preview()){/* dev-only screen address */}
  else if(entryMode==='landing'||!S.seenLanding)UI.view='landing';
  const asked=new URLSearchParams(location.search).get('view');
  if(asked==='login'||asked==='signup'){
    UI.view=AUTH.user?'home':asked;
    try{const url=new URL(location.href);url.searchParams.delete('view');history.replaceState(null,'',url.pathname+url.search+url.hash);}catch(_){}
  }
  UI.sampleOff=true;UI.sampleKnown=false;
  (async()=>{
    await probeRdsAuth();
    await loadIndustries();
    await refreshAi();
    if(USE_RDS&&AUTH.user&&!UI.v2Preview){
      S=baseState(); S.seenLanding=true; S.accountEmail=AUTH.user.email; M={};
      await loadCloudData(); await loadQuota(); await loadChannelCreds();
    }
    else if(!UI.v2Preview) applyDraftFlowFromState();
    if(UI.v2Preview) openDevV2Preview();
    if(devV2State(location.search,location.hostname)==='publishList'){openPublishList();}
    else if(devV2State(location.search,location.hostname)==='handDone'){openHandDone();}
    else if(!UI.userNav&&!UI.v2Preview){
      const authScreen=UI.view==='login'||UI.view==='signup';
      if(AUTH.user&&authScreen) UI.view='home';
      else if(!AUTH.user&&DB_STATUS==='ok'&&!authScreen) UI.view='landing';
      else if(AUTH.user&&S.seenLanding&&UI.view==='landing'&&!UI.landingByUser){
        if(shopBelongsToUser()&&S.setupDone) UI.view='home';
        else openMemberCreate();
      }
    }
    resumeOfficialCallback();housekeeping();render();runQueue();
  })();
  render();
}

}
