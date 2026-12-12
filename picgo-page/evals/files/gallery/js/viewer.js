const cover = document.getElementById('cover')
cover.src = new URL('../img/cover.png', import.meta.url).href

const FRAME_COUNT = 4
const frame = document.getElementById('frame')
let index = 1
setInterval(() => {
  frame.src = `frames/${index}.png`
  index = index % FRAME_COUNT + 1
}, 250)
