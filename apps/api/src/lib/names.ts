/**
 * ユーザー名の自動生成: 「単語 + 4桁の数字」(例: Tanuki0427)
 *
 * 組み合わせの数 = 単語数 × 10,000。下の単語は100語なので100万通り。
 * 重複は DB の UNIQUE 制約で検出し、呼び出し側で作り直す(routes/session.ts)。
 *
 * 「乱数で作って、ぶつかったら作り直す」方式にしている理由:
 * 事前に重複チェック(SELECT)をしても、その直後に別のリクエストが同じ名前を
 * 登録する可能性(競合状態)は残る。最終的に重複を防げるのは DB の制約だけなので、
 * 制約に任せて「失敗したらやり直す」ほうが確実で、クエリも1回少ない。
 */
const WORDS = [
  // 動物
  "Tanuki",
  "Kitsune",
  "Neko",
  "Inu",
  "Usagi",
  "Kuma",
  "Saru",
  "Tora",
  "Shika",
  "Risu",
  "Kame",
  "Kaeru",
  "Fukurou",
  "Tsubame",
  "Suzume",
  "Kujira",
  "Iruka",
  "Tako",
  "Ika",
  "Kani",
  "Panda",
  "Koala",
  "Rakko",
  "Penguin",
  "Lemur",
  "Otter",
  "Fennec",
  "Hamster",
  "Alpaca",
  "Capybara",
  // 食べ物
  "Mochi",
  "Dango",
  "Onigiri",
  "Sushi",
  "Tempura",
  "Udon",
  "Soba",
  "Ramen",
  "Gyoza",
  "Takoyaki",
  "Matcha",
  "Yuzu",
  "Ume",
  "Kaki",
  "Momo",
  "Ringo",
  "Mikan",
  "Ichigo",
  "Budou",
  "Nashi",
  "Taiyaki",
  "Senbei",
  "Natto",
  "Tofu",
  "Miso",
  "Wasabi",
  "Nori",
  "Kinako",
  "Anko",
  "Purin",
  // 自然
  "Sakura",
  "Kaede",
  "Ajisai",
  "Tsubaki",
  "Sumire",
  "Hinata",
  "Kumo",
  "Ame",
  "Yuki",
  "Kaze",
  "Sora",
  "Umi",
  "Yama",
  "Kawa",
  "Mori",
  "Hoshi",
  "Tsuki",
  "Niji",
  "Kiri",
  "Hotaru",
  // その他
  "Origami",
  "Kendama",
  "Daruma",
  "Furin",
  "Chochin",
  "Kasa",
  "Geta",
  "Koma",
  "Tanabata",
  "Hanabi",
  "Sensu",
  "Kokeshi",
  "Maneki",
  "Kappa",
  "Tengu",
  "Ninja",
  "Samurai",
  "Robo",
  "Pixel",
  "Comet",
] as const;

/** 0 以上 max 未満の整数を、暗号学的乱数で作る */
function randomInt(max: number): number {
  const [n = 0] = crypto.getRandomValues(new Uint32Array(1));
  return n % max;
}

export function generateUserName(): string {
  // noUncheckedIndexedAccess により WORDS[i] は undefined の可能性がある型になるので、?? で補う
  const word = WORDS[randomInt(WORDS.length)] ?? WORDS[0];
  const num = randomInt(10_000).toString().padStart(4, "0");
  return `${word}${num}`;
}
