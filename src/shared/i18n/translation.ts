// Форма перевода по исходному английскому словарю: те же ключи, строки вместо строк. Множественные формы
// i18next — суффиксы ключа: английскому хватает _one и _other, а языку с другими правилами (русскому нужны
// _few и _many) разрешены недостающие в английском формы того же ключа
type PluralSuffix = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

type PluralBase<K> = K extends `${infer Base}_other` ? Base : never;

export type Translation<T> = {
  [K in keyof T]: T[K] extends string ? string : Translation<T[K]>;
} & {
  [K in `${PluralBase<keyof T>}_${PluralSuffix}`]?: string;
};
