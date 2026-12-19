export type HelpFaq = {
  id: string;
  category: "시작하기" | "글" | "쇼츠" | "올리기" | "요금·결제" | "계정";
  frequent: boolean;
  question: string;
  answer: string;
};

export const HELP_FAQ_CHIPS = ["자주 묻는", "시작하기", "글", "쇼츠", "올리기", "요금·결제", "계정"] as const;

/** Answers follow the current app. Change the answer when the screen changes, not the screen. */
export const HELP_FAQ: HelpFaq[] = [
  {
    id: "guest",
    category: "시작하기",
    frequent: true,
    question: "가입 없이 써 볼 수 있나요?",
    answer:
      "네. 가입 없이 글 세트 5번, 쇼츠 2편을 만들어 볼 수 있어요. 가입하면 글 세트 5번과 쇼츠 2편을 새로 받아요.",
  },
  {
    id: "trial",
    category: "시작하기",
    frequent: false,
    question: "무료 체험은 기간이 있나요?",
    answer: "기간은 없어요. 횟수를 다 쓰면 가입하거나 요금제를 골라 이어서 쓸 수 있어요.",
  },
  {
    id: "posts",
    category: "글",
    frequent: false,
    question: "한 번에 어떤 글이 만들어지나요?",
    answer: "사진과 한 줄을 넣으면 고른 채널에 맞는 글을 한 번에 만들어요. 확인 화면에서 직접 고칠 수 있어요.",
  },
  {
    id: "blog",
    category: "올리기",
    frequent: true,
    question: "블로그에는 어떻게 올리나요?",
    answer:
      "글 확인 화면에서 블로그를 고르면 제목 복사, 본문 복사, 네이버 블로그 열기가 나와요. 붙여 넣은 뒤 ‘네이버에 올렸어요’를 눌러 주세요.",
  },
  {
    id: "sns",
    category: "올리기",
    frequent: false,
    question: "인스타그램·페이스북·유튜브에 바로 올라가나요?",
    answer:
      "공식 연결이 준비된 채널은 올리기 화면에서 연결한 뒤 올려요. 준비 중으로 보이면 글을 복사해서 직접 올려 주세요.",
  },
  {
    id: "shorts-fail",
    category: "쇼츠",
    frequent: true,
    question: "쇼츠가 만들어지지 않아요",
    answer:
      "화면을 새로 고친 뒤 다시 해 보세요. 영상이 다 만들어지기 전에 멈추면 쇼츠 횟수는 빠지지 않아요. 계속 안 되면 전화 02-558-5144 또는 customer@wiseinc.co.kr 로 알려 주세요.",
  },
  {
    id: "shorts-more",
    category: "쇼츠",
    frequent: false,
    question: "쇼츠를 더 만들고 싶어요",
    answer: "요금제 화면에서 쇼츠 5편을 9,900원에 충전할 수 있어요.",
  },
  {
    id: "plans",
    category: "요금·결제",
    frequent: false,
    question: "요금제는 어떻게 되나요?",
    answer:
      "베이직 월 27,500원(하루 1번, 월 30회, 쇼츠 월 4편), 프로 월 49,500원(하루 2번, 월 60회, 쇼츠 월 12편)이에요.",
  },
  {
    id: "cancel",
    category: "요금·결제",
    frequent: true,
    question: "요금제를 바꾸거나 해지하려면요?",
    answer: "우리 가게 › 요금제에서 바꾸거나 해지할 수 있어요. 해지해도 다음 결제일 전날까지는 그대로 쓸 수 있어요.",
  },
  {
    id: "refund",
    category: "요금·결제",
    frequent: false,
    question: "환불은 어떻게 하나요?",
    answer: "결제·환불은 전화 02-558-5144 또는 customer@wiseinc.co.kr 로 알려 주시면 확인해서 안내해 드려요.",
  },
  {
    id: "password",
    category: "계정",
    frequent: false,
    question: "비밀번호를 잊었어요",
    answer: "가입한 이메일을 전화 02-558-5144 또는 customer@wiseinc.co.kr 로 알려 주시면 확인해서 도와드려요.",
  },
  {
    id: "leave",
    category: "계정",
    frequent: false,
    question: "탈퇴하면 자료는 어떻게 되나요?",
    answer:
      "사용자 데이터 삭제 안내에서 요청 방법을 볼 수 있어요. 사진과 쇼츠는 자료함에서 지울 수 있고, 가입 없이 만든 자료는 브라우저의 사이트 데이터를 지우면 그 기기에서 사라져요.",
  },
];

export function helpFaqFor(chip: string): HelpFaq[] {
  if (chip === "자주 묻는") return HELP_FAQ.filter((item) => item.frequent);
  return HELP_FAQ.filter((item) => item.category === chip);
}
