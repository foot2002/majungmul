/** 비어 있으면 카카오톡 상담 버튼을 그리지 않는다. 주소를 지어내지 않는다. */
export const KAKAO_CHANNEL_URL = "";

export const CLIP_WIDTH = 419;
export const CLIP_HEIGHT = 916;
export const CLIP_CAPTION = "이해를 돕는 예시 화면이에요. 실제 화면은 앱 버전에 따라 조금 달라요.";

export type GuideStep = { title: string; detail?: string };
export type GuideTrouble = { title: string; detail: string };

export type GuideChannel = {
  slug: string;
  cardTitle: string;
  cardBody: string;
  cardTime: string;
  cardMarkSize: number;
  title: string;
  pageTitle: string;
  description: string;
  mark: string;
  color: string;
  time: string;
  intro: string;
  clip: string;
  clipAlt: string;
  steps: GuideStep[];
  extra?: {
    title: string;
    clip: string;
    clipAlt: string;
    steps: string[];
    note: string;
  };
  note?: string;
  rowImage: string;
  rowAlt: string;
  connect: string[];
  troubles: GuideTrouble[];
  nextHref: string;
  nextLabel: string;
};

export const GUIDE_CHANNELS: GuideChannel[] = [
  {
    slug: "naver-blog",
    cardTitle: "네이버 블로그",
    cardBody: "네이버 검색으로 가게를 찾는 손님이 읽는 글이에요. 네이버 아이디가 있으면 블로그도 이미 있어요.",
    cardTime: "약 5분 · 준비물: 네이버 아이디",
    cardMarkSize: 18,
    title: "네이버 블로그 만들기",
    pageTitle: "네이버 블로그 만들기 · 마중물ON",
    description: "네이버에서 '동네 + 메뉴'로 찾는 손님이 읽는 글이에요. 네이버 아이디가 있으면 블로그가 이미 만들어져 있어요.",
    mark: "N",
    color: "#0A8F4A",
    time: "약 5분 · 준비물: 네이버 아이디",
    intro: "네이버에서 '동네 + 메뉴'로 찾는 손님이 읽는 글이에요. 네이버 아이디가 있으면 블로그가 이미 만들어져 있어요.",
    clip: "howto-acc-blog",
    clipAlt: "네이버 블로그 만드는 순서를 보여 주는 예시 화면 영상",
    steps: [
      { title: "네이버에 로그인해요", detail: "아이디가 없으면 네이버 회원가입부터 해요. 가게용 아이디를 따로 만들어도 좋아요." },
      { title: "내 블로그에 들어가요", detail: "네이버 앱이나 blog.naver.com에서 '내 블로그'를 눌러요. 주소는 blog.naver.com/아이디예요." },
      { title: "블로그 이름을 가게 이름으로", detail: "블로그 '관리' 메뉴에서 블로그 이름과 별명을 가게 이름으로 바꿔요. 예: 온기카페 성수" },
      { title: "프로필과 소개글", detail: "가게 사진이나 로고를 프로필에 넣고, 소개글에 동네·업종·영업시간을 적어요." },
    ],
    note: "블로그 글은 서버가 올리지 않아요. 복사해서 네이버에 직접 붙여 넣어요.",
    rowImage: "/guide/img/row-blog.png",
    rowAlt: "마중물ON 우리 가게 화면의 채널 연결 목록 중 네이버 블로그 줄",
    connect: [
      "우리 가게 › 채널 연결에 블로그 주소 넣기",
      "글 확인 화면에서 '블로그 글 복사하고 네이버 열기'로 붙여 넣기",
      "올린 뒤 '네이버에 올렸어요' 누르기",
    ],
    troubles: [
      { title: "붙여 넣은 글이 비어 있어요", detail: "글 확인 화면에서 블로그 글을 다시 복사해 주세요." },
    ],
    nextHref: "/guide/accounts/smartplace",
    nextLabel: "다음: 스마트플레이스 →",
  },
  {
    slug: "smartplace",
    cardTitle: "스마트플레이스",
    cardBody: "네이버 지도에 가게를 올리는 곳이에요. 블로그를 연결해 두면 블로그 글이 플레이스 소식에도 떠요.",
    cardTime: "약 10분 + 네이버 확인 최대 5영업일 · 준비물: 사업자등록증",
    cardMarkSize: 18,
    title: "네이버 스마트플레이스 만들기",
    pageTitle: "네이버 스마트플레이스 만들기 · 마중물ON",
    description: "네이버 지도와 검색에 가게 정보가 뜨게 하는 곳이에요. 블로그를 연결해 두면 블로그 글이 플레이스 '소식'에도 떠요.",
    mark: "P",
    color: "#1E7A4C",
    time: "약 10분 + 네이버 확인 최대 5영업일 · 준비물: 네이버 아이디, 사업자등록증(PDF·사진)",
    intro: "네이버 지도와 검색에 가게 정보가 뜨게 하는 곳이에요. 블로그를 연결해 두면 블로그 글이 플레이스 '소식'에도 떠요.",
    clip: "howto-acc-place",
    clipAlt: "네이버 스마트플레이스 만드는 순서를 보여 주는 예시 화면 영상",
    steps: [
      { title: "스마트플레이스에 들어가요", detail: "smartplace.naver.com에 네이버 아이디로 로그인해요." },
      { title: "'업체 신규 등록'을 눌러요", detail: "사업자등록증 파일을 올리면 기본 정보가 자동으로 채워져요. 맞는지 꼭 확인해요." },
      { title: "가게 정보를 채워요", detail: "업체명, 업종, 주소, 전화번호, 영업시간, 대표 사진, 메뉴와 가격." },
      { title: "신청하고 기다려요", detail: "네이버 확인을 거쳐 보통 2시간에서 최대 5영업일 안에 반영돼요." },
    ],
    extra: {
      title: "블로그 새소식 연결 (한 번만)",
      clip: "howto-acc-placeblog",
      clipAlt: "스마트플레이스 앱에서 블로그를 연결하는 예시 화면 영상",
      steps: [
        "스마트플레이스 앱에서 '새 소식'으로 가요",
        "'블로그 연결'을 누르고 블로그 주소를 넣어 확인해요",
        "연결할 카테고리와 게시판을 골라요",
      ],
      note: "메뉴 이름과 위치는 네이버가 바꿀 수 있어요. 안 보이면 스마트플레이스 고객센터에서 '블로그 연결'을 찾아보세요.",
    },
    note: "사업자등록증 하나에 업체 하나를 등록하는 게 원칙이에요.",
    rowImage: "/guide/img/row-place.png",
    rowAlt: "마중물ON 우리 가게 화면의 채널 연결 목록 중 네이버 스마트플레이스 줄",
    connect: [
      "마중물ON '우리 가게' → '채널 연결'로 가요",
      "플레이스 소식 '설정'을 눌러 연결했다고 표시해요",
      "그다음부터 블로그에 올린 글이 하루 안에 소식에 떠요",
    ],
    troubles: [
      { title: "등록이 반려됐어요", detail: "사업자등록증의 상호·주소와 입력한 정보가 같은지 확인하고 다시 신청해요." },
    ],
    nextHref: "/guide/accounts/instagram",
    nextLabel: "다음: 인스타그램 →",
  },
  {
    slug: "instagram",
    cardTitle: "인스타그램 프로페셔널",
    cardBody: "사진과 쇼츠를 올리는 곳이에요. 마중물ON으로 올리려면 개인 계정을 프로페셔널 계정으로 바꿔야 해요.",
    cardTime: "약 3분 · 준비물: 인스타그램 앱",
    cardMarkSize: 16,
    title: "인스타그램 프로페셔널 만들기",
    pageTitle: "인스타그램 프로페셔널 계정 만들기 · 마중물ON",
    description: "사진과 쇼츠를 올리는 곳이에요. 마중물ON이 대신 올리려면 '프로페셔널 계정'이어야 해요. 바꾸는 건 무료예요.",
    mark: "IG",
    color: "#C13584",
    time: "약 3분 · 준비물: 인스타그램 앱",
    intro: "사진과 쇼츠를 올리는 곳이에요. 마중물ON이 대신 올리려면 '프로페셔널 계정'이어야 해요. 바꾸는 건 무료예요.",
    clip: "howto-acc-insta",
    clipAlt: "인스타그램 프로페셔널 만드는 순서를 보여 주는 예시 화면 영상",
    steps: [
      { title: "앱에서 내 프로필로 가요", detail: "계정이 없으면 인스타그램 앱에서 새 계정부터 만들어요." },
      { title: "오른쪽 위 메뉴(≡) → '설정 및 활동'" },
      { title: "'프로페셔널용' 아래 '계정 유형 및 도구'" },
      { title: "'프로페셔널 계정으로 전환'" },
      { title: "카테고리를 고르고 '비즈니스' 선택 → 완료", detail: "카테고리 예: 카페, 음식점, 미용실" },
    ],
    note: "프로페셔널 계정은 비공개로 둘 수 없어요. 손님이 볼 수 있게 공개로 운영해요.",
    rowImage: "/guide/img/row-insta.png",
    rowAlt: "마중물ON 우리 가게 화면의 채널 연결 목록 중 인스타그램 프로페셔널 줄",
    connect: [
      "'우리 가게' → '채널 연결' → 인스타그램 '연결'",
      "'공식 계정 연결' 버튼을 눌러요",
      "인스타그램 로그인 화면에서 로그인하고 '허용'",
      "'게시할 계정'에서 가게 계정을 골라요 (페이스북 페이지 연결은 필요 없어요)",
    ],
    troubles: [
      { title: "연결이 안 돼요", detail: "아직 개인 계정이면 프로페셔널 계정으로 먼저 바꿔 주세요." },
      { title: "다른 계정이 연결됐어요", detail: "인스타그램 앱에서 가게 계정으로 바꾼 뒤 다시 연결해요." },
    ],
    nextHref: "/guide/accounts/threads",
    nextLabel: "다음: 스레드 →",
  },
  {
    slug: "threads",
    cardTitle: "스레드",
    cardBody: "짧은 글로 소식을 나누는 곳이에요. 인스타그램 계정으로 바로 시작해요.",
    cardTime: "약 2분 · 준비물: 인스타그램 계정",
    cardMarkSize: 18,
    title: "스레드 만들기",
    pageTitle: "스레드 만들기 · 마중물ON",
    description: "짧은 글로 가게 소식을 나누는 곳이에요. 인스타그램 계정으로 바로 만들 수 있어요.",
    mark: "@",
    color: "#16181D",
    time: "약 2분 · 준비물: 인스타그램 계정",
    intro: "짧은 글로 가게 소식을 나누는 곳이에요. 인스타그램 계정으로 바로 만들 수 있어요.",
    clip: "howto-acc-threads",
    clipAlt: "스레드 만드는 순서를 보여 주는 예시 화면 영상",
    steps: [
      { title: "Threads 앱을 설치해요", detail: "앱 이름은 'Threads'예요. 컴퓨터에서는 threads.com에서 해도 돼요." },
      { title: "인스타그램 계정으로 로그인해요", detail: "가게 인스타그램 계정을 골라요. 이름은 인스타그램과 같게 써요." },
      { title: "프로필을 확인해요", detail: "프로필 사진과 소개는 인스타그램에서 가져올 수 있어요." },
      { title: "공개 프로필로 둬요", detail: "손님이 볼 수 있게 공개로 설정해요." },
    ],
    rowImage: "/guide/img/row-threads.png",
    rowAlt: "마중물ON 우리 가게 화면의 채널 연결 목록 중 스레드 줄",
    connect: [
      "'우리 가게' → '채널 연결' → 스레드 '연결'",
      "'공식 계정 연결' → 로그인 → '허용'",
    ],
    troubles: [
      { title: "개인 인스타그램으로 만들어졌어요", detail: "가게 인스타그램 계정으로 스레드를 만들어 주세요." },
    ],
    nextHref: "/guide/accounts/facebook",
    nextLabel: "다음: 페이스북 페이지 →",
  },
  {
    slug: "facebook",
    cardTitle: "페이스북 페이지",
    cardBody: "개인 프로필이 아니라 가게 이름으로 만드는 '페이지'가 있어야 올릴 수 있어요. 만드는 건 무료예요.",
    cardTime: "약 5분 · 준비물: 개인 페이스북 계정",
    cardMarkSize: 18,
    title: "페이스북 페이지 만들기",
    pageTitle: "페이스북 페이지 만들기 · 마중물ON",
    description: "페이스북은 개인 프로필이 아니라 가게 이름으로 만든 '페이지'에 올려요. 만드는 건 무료예요.",
    mark: "f",
    color: "#1565C0",
    time: "약 5분 · 준비물: 개인 페이스북 계정",
    intro: "페이스북은 개인 프로필이 아니라 가게 이름으로 만든 '페이지'에 올려요. 만드는 건 무료예요.",
    clip: "howto-acc-facebook",
    clipAlt: "페이스북 페이지 만드는 순서를 보여 주는 예시 화면 영상",
    steps: [
      { title: "페이스북에 로그인해요", detail: "페이지는 개인 계정으로 만들고 관리해요." },
      { title: "메뉴 → '페이지' → '새 페이지 만들기'", detail: "컴퓨터에서는 facebook.com/pages/creation 으로 바로 가도 돼요." },
      { title: "페이지 이름과 카테고리", detail: "이름은 가게 이름, 카테고리 예: 카페, 한식당." },
      { title: "사진과 정보를 채워요", detail: "프로필 사진(로고), 커버 사진, 주소, 전화번호, 영업시간." },
    ],
    rowImage: "/guide/img/row-facebook.png",
    rowAlt: "마중물ON 우리 가게 화면의 채널 연결 목록 중 페이스북 페이지 줄",
    connect: [
      "'우리 가게' → '채널 연결' → 페이스북 페이지 '연결'",
      "'공식 계정 연결' → 페이스북 로그인 → 가게 페이지를 고르고 '허용'",
      "'게시할 페이스북 페이지'에서 가게 페이지를 골라요",
    ],
    troubles: [
      { title: "페이지가 목록에 없어요", detail: "연결할 때 그 페이지를 선택했는지, 내가 페이지 관리자인지 확인해요." },
    ],
    nextHref: "/guide/accounts/youtube",
    nextLabel: "다음: 유튜브 채널 →",
  },
  {
    slug: "youtube",
    cardTitle: "유튜브 채널",
    cardBody: "쇼츠 영상을 올리는 곳이에요. 구글 계정만으로는 안 되고, 그 안에 채널을 하나 만들어야 해요.",
    cardTime: "약 5분 · 준비물: 구글 계정",
    cardMarkSize: 16,
    title: "유튜브 채널 만들기",
    pageTitle: "유튜브 채널 만들기 · 마중물ON",
    description: "쇼츠 영상을 올리는 곳이에요. 구글 계정만으로는 영상을 올릴 수 없고, 그 안에 채널이 있어야 해요.",
    mark: "YT",
    color: "#CC0000",
    time: "약 5분 · 준비물: 구글 계정(Gmail)",
    intro: "쇼츠 영상을 올리는 곳이에요. 구글 계정만으로는 영상을 올릴 수 없고, 그 안에 채널이 있어야 해요.",
    clip: "howto-acc-youtube",
    clipAlt: "유튜브 채널 만드는 순서를 보여 주는 예시 화면 영상",
    steps: [
      { title: "유튜브에 구글 계정으로 로그인해요" },
      { title: "오른쪽 위 프로필 사진 → '설정'" },
      { title: "'새 채널 만들기'" },
      { title: "프로필 사진, 이름, 핸들을 정해요", detail: "이름은 가게 이름, 핸들은 @가게이름처럼 지어요." },
      { title: "'채널 만들기'를 누르면 끝" },
    ],
    note: "가게 이름으로 여러 사람이 같이 관리하려면 '브랜드 계정' 채널로 만들 수 있어요.",
    rowImage: "/guide/img/row-youtube.png",
    rowAlt: "마중물ON 우리 가게 화면의 채널 연결 목록 중 유튜브 채널 줄",
    connect: [
      "마중물에서 쇼츠를 만든 뒤 '올리기' → 'YouTube 연결'을 눌러요",
      "Google 공식 화면에서 내 계정과 채널을 선택하고 게시 권한을 허용해요",
      "돌아오면 연결된 채널 이름과 영상·제목을 확인하고 게시해요. API 키는 필요 없어요",
    ],
    troubles: [
      { title: "다른 채널에 올리고 싶어요", detail: "'Google에서 채널 변경'을 누르고 게시할 채널의 Google 계정으로 다시 연결해요." },
      { title: "연결 준비 중이라고 나와요", detail: "마중물의 연결 설정이 필요한 상태예요. 고객센터에 문의해 주세요. 직접 개발자 설정을 하실 필요는 없어요." },
      { title: "채널이 없다고 나와요", detail: "로그인한 Google 계정에 YouTube 채널이 있는지 확인해요." },
    ],
    nextHref: "/guide/accounts",
    nextLabel: "다 만들었어요 · 모아보기로 →",
  },
];

const bySlug = new Map(GUIDE_CHANNELS.map((channel) => [channel.slug, channel]));

export function guideChannel(slug: string) {
  return bySlug.get(slug);
}
