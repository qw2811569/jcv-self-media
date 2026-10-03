// 某一集資料夾裡「可能是 actual 逐字稿」的檔名。builder 挑前集／上一個週五實錄，與 prepare 續接指紋
// 判斷「那個資料夾的改動會不會改變 prepare 結果」，都用這一份規則；製作備註等其他檔不在候選內。
import fs from 'node:fs'
import path from 'node:path'

// 週五 brief 從這一集起綁 parent_friday_transcript；builder 與 prepare 指紋用同一個起點。
export const PARENT_FRIDAY_TRANSCRIPT_FIRST_EPISODE = 61

// 舊解析器的四層檔名規則，原樣保留。
export function transcriptCandidateTiers(names, episode) {
  const upper = episode.toUpperCase()
  const lower = episode.toLowerCase()
  const plainEpisodeTxt = names.filter((name) => name === `${upper}.txt`)
  const exactTranscriptTxt = names.filter((name) => name === `${upper}.逐字稿.txt`)
  const datedPlainTxt = names.filter((name) => {
    const lowerName = name.toLowerCase()
    return lowerName.endsWith('.txt') && lowerName.includes(lower) &&
      !lowerName.includes('.raw.') && !lowerName.includes('逐字稿') && !lowerName.includes('asr-prompt')
      && !lowerName.includes('audio-edit-filter') && !lowerName.includes('script-vs-delivery')
  })
  const markdownTranscript = names.filter((name) => name.toLowerCase() === `${lower}-逐字稿.md`)
  // 已校對的逐字稿優先於同集多份 ASR .txt sidecar；後者不能因檔名含集號就擠掉成品。
  return [plainEpisodeTxt, exactTranscriptTxt, markdownTranscript, datedPlainTxt]
}

// 集資料夾第一層的一般檔（略過 symlink／目錄）；資料夾不存在＝空。
export function episodeFileNames(podcastDir, episode) {
  const directory = path.join(path.resolve(podcastDir), episode)
  try {
    return fs.readdirSync(directory).filter((name) => {
      try {
        const stats = fs.lstatSync(path.join(directory, name))
        return stats.isFile() && !stats.isSymbolicLink()
      } catch {
        return false
      }
    })
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}
