export type ExamplePhoto = { summary?: string; kind?: string };
export type ExampleShop = {
  name: string;
  area: string;
  hours: string;
  menuName: string;
  price: number;
  strength: string;
  story: string;
  topic: string;
  note: string;
  photo: string;
};
type Draft = { title: string; body: string };

const SETS = [
  {
    match: /유자|라떼/,
    topic: "직접 담근 유자 라떼",
    topics: ["직접 담근 유자 라떼", "유자청으로 만든 한 잔", "오늘 추천 유자 라떼", "성수동의 따뜻한 유자 라떼", "유자 슬라이스를 올린 한 잔"],
    description: "직접 담근 유자청으로 만든 유자 라떼예요. 잔 위에 유자 슬라이스를 올리고, 너무 달지 않게 준비해요.",
    audiences: ["달지 않은 음료를 찾는 분", "창가에 앉아 쉬고 싶은 분", "포장해서 가는 분", "혼자 오는 손님"],
    reasons: ["오늘의 메뉴", "직접 담근 재료", "따뜻한 한 잔"],
    questions: ["유자청은 얼마나 두고 쓰나요?", "차갑게도 주문할 수 있나요?"],
  },
  {
    match: /창가|햇살|공간/,
    topic: "오후 햇살 창가 자리",
    topics: ["오후 햇살 창가 자리", "혼자 오기 좋은 창가", "노트북 하기 좋은 자리", "성수동 조용한 카페", "오후 3시 창가"],
    description: "오후 3시쯤 햇살이 가장 잘 드는 창가 자리예요. 혼자 오시는 분을 위해 자리를 비워 두고, 콘센트도 있어요.",
    audiences: ["혼자 오는 손님", "노트북 작업하는 분", "조용한 자리를 찾는 분", "오후에 들르는 분"],
    reasons: ["공간 소개", "오늘의 한 장", "창가 자리"],
    questions: ["창가 자리는 몇 석인가요?", "콘센트는 모든 자리에 있나요?"],
  },
  {
    match: /브런치|토스트|샐러드/,
    topic: "주말 브런치 세트",
    topics: ["주말 브런치 세트", "토·일 오전 브런치", "토스트와 샐러드", "느긋한 주말 아침", "성수동 브런치"],
    description: "토스트, 샐러드, 스크램블이 함께 나오는 주말 브런치 세트예요. 토·일 오전에만 준비해요.",
    audiences: ["주말 아침에 나오는 분", "브런치를 찾는 분", "천천히 식사하는 분", "성수동에 오는 손님"],
    reasons: ["주말 메뉴", "오늘의 한 장", "브런치 시간"],
    questions: ["브런치는 몇 시까지 주문할 수 있나요?", "음료는 세트에 포함되나요?"],
  },
];

const FALLBACK = {
  topic: "우리 가게 소개",
  topics: ["우리 가게 소개", "오늘 준비한 메뉴", "성수동 온기카페", "직접 담근 수제청", "창가에서 쉬는 시간"],
  description: "성수동에서 직접 담근 수제청과 조용한 창가 자리를 준비하는 온기카페예요.",
  audiences: ["동네에 들르는 손님", "조용한 카페를 찾는 분", "수제 음료를 찾는 분", "혼자 오는 손님"],
  reasons: ["가게 소개", "오늘의 한 장", "직접 만든 메뉴"],
  questions: ["오늘 가장 알리고 싶은 메뉴는 무엇인가요?", "손님께 먼저 알려 주고 싶은 점이 있나요?"],
};

export function examplePhotoPreparation(photo: ExamplePhoto = {}) {
  const set = SETS.find((item) => item.match.test(`${photo.summary || ""} ${photo.kind || ""}`)) || FALLBACK;
  return {
    topic: set.topic,
    topics: set.topics,
    description: set.description,
    audiences: set.audiences,
    reasons: set.reasons,
    questions: set.questions,
    photos: [{ index: 0, summary: photo.summary || set.description, kind: photo.kind || "메뉴", storePhoto: true, faces: false, menu: [] as string[] }],
  };
}

export function exampleDrafts(shop: ExampleShop) {
  const name = shop.name || "온기카페";
  const area = shop.area || "성수동";
  const topic = shop.topic || "우리 가게 소개";
  const seen = shop.photo || shop.note || `${name}에서 준비한 오늘의 모습`;
  const price = shop.menuName && shop.price ? `${shop.menuName} ${shop.price.toLocaleString("ko-KR")}원` : "";
  const hours = shop.hours ? `영업시간은 ${shop.hours}예요.` : "영업시간은 가게 문 안내에 적어 두었어요.";
  const story = shop.story || "오후 햇살이 드는 창가 자리는 혼자 오시는 분을 위해 비워 둬요.";
  const strength = shop.strength || "직접 담근 수제청";
  const blog = [
    `${area} ${name}입니다. 오늘은 ${topic} 소식을 전해 드려요.`,
    seen,
    story,
    `${strength}을 그대로 살려 드려요.${price ? ` 대표 메뉴는 ${price}이에요.` : ""} ${hours}`,
    "성수역에서 걸어오시면 창가가 먼저 보여요. 자리 6석은 혼자 오시는 손님을 위해 비워 두고, 콘센트도 있어서 노트북을 잠시 두기 좋아요. 너무 달지 않게, 직접 담근 재료만 사용합니다.",
    "포장도 되고, 매장에 앉아 천천히 드셔도 돼요. 편하게 들러주세요.",
  ].join("\n\n");
  return {
    blog: { title: `${area} ${name} | ${topic}`.slice(0, 40), body: blog },
    insta: { title: "", body: `${seen}\n${price || strength}\n${area} ${name}에 편하게 들러주세요.\n\n#${area}카페 #${name.replace(/\s/g, "")} #수제청` },
    shorts: { title: `${topic} | ${name}`.slice(0, 40), body: `${topic.slice(0, 18)}\n${(price || name).slice(0, 18)}\n편하게 들러주세요` },
    threads: { title: "", body: `${topic} 이야기예요. ${story.slice(0, 70)} ${area} ${name}에 들러주세요.` },
    facebook: { title: "", body: `${name} 소식입니다. ${topic}. ${seen} ${price ? price + "이에요. " : ""}${hours} 편하게 들러주세요.` },
    daangn: { title: "", body: "" },
  };
}

export function exampleRewrite(kind: string, draft: Draft): Draft {
  const title = draft.title || "";
  const body = String(draft.body || "").replace(/^오늘 기분 좋게 전해 드려요\.\n\n/, "");
  if (kind === "short") {
    const first = body.split("\n").map((line) => line.trim()).filter(Boolean)[0] || "오늘 소식을 전해요.";
    return { title, body: `${first}\n\n편하게 들러주세요.` };
  }
  if (kind === "detail") return { title, body: `${body}\n\n오후 3시 창가 6석은 혼자 오시는 분을 위해 비워 둬요. 편하게 들러주세요.` };
  if (kind === "friendly") return { title, body: `오늘 기분 좋게 전해 드려요.\n\n${body}` };
  const note = String(kind).replace(/^사장님 요청:\s*/, "").trim().slice(0, 80);
  return { title, body: note ? `${body}\n\n${note}` : body };
}
