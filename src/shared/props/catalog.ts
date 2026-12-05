export const curios = {
  kettle: ['00100', '01110', '11111', '01111', '00110'],
  gem: ['01110', '11011', '11111', '01110', '00100'],
  elephant: ['11100', '11110', '10111', '10101', '10100'],
  console: ['11111', '10001', '11011', '10001', '11111'],
  glider: ['00001', '00111', '11111', '01110', '00100'],
  robot: ['01010', '11111', '10101', '11111', '01010'],
  moon: ['00110', '01100', '01000', '01101', '00110'],
  lightning: ['00110', '01100', '11110', '00110', '01100'],
  loom: ['10001', '11011', '11111', '11011', '10001'],
  terminal: ['10001', '01001', '00101', '01000', '10011'],
  markup: ['01010', '10001', '10001', '10001', '01010'],
  swatches: ['10101', '10101', '11111', '10101', '10101'],
  kite: ['00100', '01110', '11111', '01111', '00101'],
  potion: ['01110', '00100', '01110', '11011', '01110'],
  tower: ['11100', '00111', '11100', '00111', '11100'],
  chart: ['00001', '00011', '01011', '01011', '11111'],
  orrery: ['00100', '10101', '01110', '10101', '00100'],
  chip: ['01010', '11111', '11011', '11111', '01010'],
  prism: ['11111', '10001', '11011', '01110', '00100'],
  arcade: ['01110', '11111', '10001', '11011', '11111'],
  gopher: ['10101', '11111', '10001', '11111', '01110'],
} as const;

export type PropKind = 'monitors' | 'workbench' | 'books' | 'rack' | 'plant' | 'seat' | 'lamp' | 'trophy' | 'gold-trophy' | 'neon' | keyof typeof curios;
export type PropSpec = { kind: PropKind; width: number; depth: number; accent: string };
export type LanguageProp = PropSpec & { wall: [string, string]; poster: string };

export const languageProps: Record<string, LanguageProp> = {
  Rust: { kind: 'workbench', width: 3, depth: 1, accent: '#f0a36d', wall: ['#915c57', '#ca8d6f'], poster: 'RUST' },
  Python: { kind: 'books', width: 3, depth: 1, accent: '#87c7a1', wall: ['#69847a', '#9fa77e'], poster: 'PYTHON' },
  TypeScript: { kind: 'monitors', width: 3, depth: 1, accent: '#8bbde9', wall: ['#676786', '#8a99b8'], poster: 'TYPESCRIPT' },
  JavaScript: { kind: 'arcade', width: 2, depth: 1, accent: '#e7c67b', wall: ['#8f7763', '#b8a174'], poster: 'JAVASCRIPT' },
  'C++': { kind: 'rack', width: 2, depth: 1, accent: '#b2b7f4', wall: ['#565d7a', '#8b8fa8'], poster: 'C++' },
  Go: { kind: 'gopher', width: 2, depth: 1, accent: '#80d6d9', wall: ['#538289', '#85b1ae'], poster: 'GO' },
  Java: { kind: 'kettle', width: 2, depth: 1, accent: '#f2a16b', wall: ['#80574d', '#b78467'], poster: 'JAVA' },
  Ruby: { kind: 'gem', width: 2, depth: 1, accent: '#f27b8c', wall: ['#854958', '#bb6572'], poster: 'RUBY' },
  PHP: { kind: 'elephant', width: 2, depth: 1, accent: '#b4aaf3', wall: ['#625e86', '#9691bc'], poster: 'PHP' },
  'C#': { kind: 'console', width: 2, depth: 1, accent: '#9ce2ad', wall: ['#526c63', '#7b9e85'], poster: 'C#' },
  Swift: { kind: 'glider', width: 2, depth: 1, accent: '#ffa379', wall: ['#8b5b61', '#c4887c'], poster: 'SWIFT' },
  Kotlin: { kind: 'robot', width: 2, depth: 1, accent: '#df9afa', wall: ['#73558c', '#a077a8'], poster: 'KOTLIN' },
  Lua: { kind: 'moon', width: 2, depth: 1, accent: '#b3caff', wall: ['#4d5f89', '#7689b7'], poster: 'LUA' },
  Zig: { kind: 'lightning', width: 2, depth: 1, accent: '#ffd47e', wall: ['#8e6b48', '#be985b'], poster: 'ZIG' },
  Haskell: { kind: 'loom', width: 2, depth: 1, accent: '#bca2e2', wall: ['#6d567a', '#967eab'], poster: 'HASKELL' },
  Shell: { kind: 'terminal', width: 2, depth: 1, accent: '#9bd6a2', wall: ['#4f6d54', '#83a075'], poster: 'SHELL' },
  HTML: { kind: 'markup', width: 2, depth: 1, accent: '#ffac84', wall: ['#935e52', '#bd826b'], poster: 'HTML' },
  CSS: { kind: 'swatches', width: 2, depth: 1, accent: '#cfa7ff', wall: ['#72548a', '#a689be'], poster: 'CSS' },
  Dart: { kind: 'kite', width: 2, depth: 1, accent: '#89d8ff', wall: ['#466e88', '#78a6bf'], poster: 'DART' },
  Elixir: { kind: 'potion', width: 2, depth: 1, accent: '#c880ea', wall: ['#6d4a79', '#a16caf'], poster: 'ELIXIR' },
  Scala: { kind: 'tower', width: 2, depth: 1, accent: '#f58985', wall: ['#854b59', '#b6777b'], poster: 'SCALA' },
  R: { kind: 'chart', width: 2, depth: 1, accent: '#83bfe6', wall: ['#4e6e87', '#86a4ba'], poster: 'R' },
  Julia: { kind: 'orrery', width: 2, depth: 1, accent: '#dbb5f2', wall: ['#75645e', '#a19483'], poster: 'JULIA' },
  C: { kind: 'chip', width: 2, depth: 1, accent: '#85bac2', wall: ['#4e646a', '#81979a'], poster: 'C' },
  Vue: { kind: 'prism', width: 2, depth: 1, accent: '#87d8a2', wall: ['#426c67', '#7b9c8c'], poster: 'VUE' },
};

export const fallbackProp: LanguageProp = {
  kind: 'monitors', width: 3, depth: 1, accent: '#dcb3ed', wall: ['#816686', '#b28eb0'], poster: 'DEVWORLD',
};
