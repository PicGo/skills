import { formatTrips } from './lib/format.js'

const line = document.getElementById('badge-line')
const badge = document.createElement('img')
badge.src = './img/badge.png'
badge.alt = ''
badge.width = 24
line.append(badge, ` ${formatTrips(128)} logged this month`)
