import type { PlushSpeciesId } from '../physics/PhysicsConfig';
import type { FluffylandPlushMeta } from '../scene/FluffylandPlushies';
import { getLocale } from './index';

interface PlushText {
  name: string;
  plushTitle: string;
  fabricLabel: string;
  weightLabel: string;
  voiceLine: string;
}

const JA_PLUSH: Record<PlushSpeciesId, PlushText> = {
  honey_bear: {
    name: 'はちみつベア',
    plushTitle: '赤いマフラーのはちみつベア',
    fabricLabel: 'ベロア・ニットマフラー',
    weightLabel: '軽め · 240g',
    voiceLine: '赤いマフラーのはちみつベアが、よちよちおうちについてくるよ！',
  },
  cream_bunny: {
    name: 'クリームうさぎ',
    plushTitle: 'リボンをつけたたれ耳うさぎ',
    fabricLabel: 'ボア・サテンリボン',
    weightLabel: '軽め · 230g',
    voiceLine: 'ふわふわのクリームうさぎが、手のひらにすりすり！',
  },
  peach_shiba: {
    name: 'もも柴',
    plushTitle: 'チェックのバンダナとまろ眉の柴犬',
    fabricLabel: 'ピーチ起毛・綿',
    weightLabel: '標準 · 250g',
    voiceLine: 'もも柴がくるんと巻いたしっぽを振って、ワンとごあいさつ！',
  },
  berry_cat: {
    name: 'いちご三毛猫',
    plushTitle: '小さな鈴の首輪をつけた三毛猫',
    fabricLabel: 'ミンキー・真ちゅうの鈴',
    weightLabel: '軽量 · 220g',
    voiceLine: 'ちりんちりん！いちご三毛猫が鈴を鳴らして胸に飛び込んできたよ！',
  },
  seasalt_penguin: {
    name: 'しおペンギン',
    plushTitle: 'ミント色のスヌードを巻いたまんまるペンギン',
    fabricLabel: 'ベロア・ニットスヌード',
    weightLabel: 'まんまる · 235g',
    voiceLine: 'しおペンギンが小さな羽をぱたぱた。ひんやり気持ちいいね！',
  },
  yuzu_duck: {
    name: 'ゆずアヒル',
    plushTitle: 'セーラー襟とぴょこんと立った前髪のアヒル',
    fabricLabel: 'ピーチ起毛・セーラー襟',
    weightLabel: '軽量 · 215g',
    voiceLine: 'ガーガー！前髪ぴょこん、ゆずアヒルの登場だよ！',
  },
  blueberry_redpanda: {
    name: 'ベリーレッサーパンダ',
    plushTitle: 'オーバーオールと大きなしっぽの限定レッサーパンダ',
    fabricLabel: 'ベロア・ニットのつなぎ',
    weightLabel: 'ずっしりレア · 340g',
    voiceLine: 'やったね！ブルーベリー色のつなぎを着たレアなレッサーパンダだよ！',
  },
  caramel_capybara: {
    name: 'キャラメルカピバラ',
    plushTitle: '頭にみかんをのせたのんびりカピバラ',
    fabricLabel: '厚手ボア・毛糸のみかん',
    weightLabel: '重量級レア · 480g',
    voiceLine: 'お見事！ずっしり重いキャラメルカピバラをみかんごとゲット！',
  },
  nebula_unicorn: {
    name: '星雲ユニコーン',
    plushTitle: '金色の角が輝く星雲のシークレット',
    fabricLabel: '星雲ボア・サテンの角',
    weightLabel: '伝説のシークレット · 210g',
    voiceLine: '大当たり！伝説の星雲ユニコーンがきらきら輝いているよ！',
  },
};

const KO_PLUSH: Record<PlushSpeciesId, PlushText> = {
  honey_bear: {
    name: '허니 베어',
    plushTitle: '빨간 목도리를 두른 허니 베어',
    fabricLabel: '벨루어 · 니트 목도리',
    weightLabel: '가벼움 · 240g',
    voiceLine: '빨간 목도리를 두른 허니 베어가 뒤뚱뒤뚱 집까지 따라가요!',
  },
  cream_bunny: {
    name: '크림 토끼',
    plushTitle: '리본을 단 긴 귀의 크림 토끼',
    fabricLabel: '양털 보아 · 새틴 리본',
    weightLabel: '가벼움 · 230g',
    voiceLine: '보들보들한 크림 토끼가 손바닥에 얼굴을 비벼요!',
  },
  peach_shiba: {
    name: '복숭아 시바견',
    plushTitle: '체크 스카프를 두른 눈썹이 귀여운 시바견',
    fabricLabel: '피치 기모 · 체크 면',
    weightLabel: '보통 · 250g',
    voiceLine: '복숭아 시바견이 돌돌 말린 꼬리를 흔들며 멍멍 인사해요!',
  },
  berry_cat: {
    name: '딸기 삼색냥이',
    plushTitle: '작은 방울 목걸이를 한 삼색 고양이',
    fabricLabel: '밍키 원단 · 황동 방울',
    weightLabel: '깃털처럼 가벼움 · 220g',
    voiceLine: '딸랑딸랑! 딸기 삼색냥이가 방울을 울리며 품에 뛰어들어요!',
  },
  seasalt_penguin: {
    name: '바다소금 펭귄',
    plushTitle: '민트색 목도리를 두른 통통한 펭귄',
    fabricLabel: '벨루어 · 니트 워머',
    weightLabel: '통통함 · 235g',
    voiceLine: '바다소금 펭귄이 작은 날개를 파닥여요. 시원한 바람이 솔솔!',
  },
  yuzu_duck: {
    name: '유자 오리',
    plushTitle: '세일러 칼라에 삐죽 솟은 머리털이 귀여운 오리',
    fabricLabel: '피치 기모 · 세일러 칼라',
    weightLabel: '가벼움 · 215g',
    voiceLine: '꽥꽥! 머리털이 쫑긋 솟은 유자 오리가 도착했어요!',
  },
  blueberry_redpanda: {
    name: '블루베리 레서판다',
    plushTitle: '멜빵바지를 입은 꼬리가 풍성한 한정판 레서판다',
    fabricLabel: '벨루어 · 니트 멜빵바지',
    weightLabel: '묵직한 희귀 인형 · 340g',
    voiceLine: '우와! 멜빵바지를 입은 희귀한 블루베리 레서판다를 뽑았어요!',
  },
  caramel_capybara: {
    name: '캐러멜 카피바라',
    plushTitle: '머리에 귤을 얹은 느긋한 카피바라',
    fabricLabel: '두꺼운 보아 · 니트 귤',
    weightLabel: '헤비급 희귀 인형 · 480g',
    voiceLine: '대단해요! 묵직한 캐러멜 카피바라를 귤까지 함께 뽑았어요!',
  },
  nebula_unicorn: {
    name: '성운 유니콘',
    plushTitle: '황금빛 뿔이 반짝이는 비밀의 유니콘',
    fabricLabel: '별무늬 보아 · 새틴 뿔',
    weightLabel: '전설의 히든 인형 · 210g',
    voiceLine: '대박! 전설의 성운 유니콘이 반짝이며 찾아왔어요!',
  },
};

export function plushText(meta: FluffylandPlushMeta): PlushText {
  switch (getLocale()) {
    case 'ja': return JA_PLUSH[meta.id];
    case 'ko': return KO_PLUSH[meta.id];
    case 'zh': return {
      name: meta.nameCn, plushTitle: meta.plushTitle, fabricLabel: meta.fabricLabel,
      weightLabel: meta.weightLabel, voiceLine: meta.voiceLine,
    };
    case 'en': return {
      name: meta.nameEn, plushTitle: meta.plushTitleEn, fabricLabel: meta.fabricLabelEn,
      weightLabel: meta.weightLabelEn, voiceLine: meta.voiceLineEn,
    };
  }
}
