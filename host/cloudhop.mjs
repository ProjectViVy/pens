import { openBuiltin } from './builtin.mjs'

export function gameOrigin(result) {
  const { url } = JSON.parse(result?.content?.[0]?.text ?? '{}')
  if (typeof url !== 'string' || !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(url) ||
      Number(url.split(':').at(-1)) > 65535) throw Error('无效的游戏地址')
  return url
}

export async function cloudhopUrl(options) {
  return gameOrigin(await openBuiltin(options, 'cloudhop', 'get_state'))
}
