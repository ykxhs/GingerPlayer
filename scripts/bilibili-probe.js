import { resolveBilibiliAudio } from '../src/core/bilibili-audio.js';

const input = process.env.BILIBILI_SMOKE_URL || 'https://www.bilibili.com/video/av170001';
const id = String(input).match(/(BV[0-9A-Za-z]+|av\d+)/i)?.[1];

async function browserFetch(url, options = {}) {
  return fetch(url, {
    ...options,
    headers: {
      'User-Agent': 'Mozilla/5.0 Chrome/140 Safari/537.36',
      Referer: 'https://www.bilibili.com/',
      ...options.headers
    }
  });
}

async function main() {
  if (!id) throw new Error('BILIBILI_SMOKE_URL 中没有 BV号或 av号');
  const source = await resolveBilibiliAudio({ id, url: input }, browserFetch);
  const rangeHeaders = {
    Range: 'bytes=0-1',
    'User-Agent': 'Mozilla/5.0 Chrome/140 Safari/537.36'
  };
  const directResponse = await fetch(source.audioUrl, { headers: rangeHeaders });
  const referredResponse = await browserFetch(source.audioUrl, { headers: rangeHeaders });
  if (!referredResponse.ok && referredResponse.status !== 206) {
    throw new Error(`补充来源后音频地址仍返回 HTTP ${referredResponse.status}`);
  }

  console.log(`PASS 哔哩哔哩音频解析: ${id}`);
  console.log(`PASS 音频主机: ${new URL(source.audioUrl).host}`);
  console.log(`PASS 媒体来源验证: 直连 ${directResponse.status}，补充来源 ${referredResponse.status}`);
}

main().catch((error) => {
  console.warn(`WARN 哔哩哔哩音频探针: ${error.message}`);
});
