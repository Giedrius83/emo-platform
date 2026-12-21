const CONDITIONS = [
  [[0], 'clear sky'],
  [[1, 2], 'partly cloudy'],
  [[3], 'overcast'],
  [[45, 48], 'fog'],
  [[51, 53, 55, 56, 57], 'drizzle'],
  [[61, 63, 65, 66, 67], 'rain'],
  [[71, 73, 75, 77], 'snow'],
  [[80, 81, 82], 'rain showers'],
  [[85, 86], 'snow showers'],
  [[95, 96, 99], 'thunderstorm'],
]

export const describeCode = (code) =>
  CONDITIONS.find(([codes]) => codes.includes(code))?.[1] ?? 'unknown'

async function getJson(url, fetchFn) {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`Weather service answered ${res.status}`)
  return res.json()
}

/** Current conditions and a three-day forecast from Open-Meteo (no key needed). */
export async function getWeather(city, fetchFn = fetch) {
  const geo = await getJson(
    `https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(city)}`,
    fetchFn,
  )
  const place = geo.results?.[0]
  if (!place) return { error: `No place called "${city}" was found.` }

  const query = new URLSearchParams({
    latitude: place.latitude,
    longitude: place.longitude,
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    wind_speed_unit: 'ms',
    timezone: 'auto',
    forecast_days: '3',
  })
  const data = await getJson(`https://api.open-meteo.com/v1/forecast?${query}`, fetchFn)

  return {
    place: [place.name, place.country].filter(Boolean).join(', '),
    now: {
      condition: describeCode(data.current.weather_code),
      temperatureC: data.current.temperature_2m,
      feelsLikeC: data.current.apparent_temperature,
      windMetersPerSecond: data.current.wind_speed_10m,
    },
    days: data.daily.time.map((date, i) => ({
      date,
      condition: describeCode(data.daily.weather_code[i]),
      highC: data.daily.temperature_2m_max[i],
      lowC: data.daily.temperature_2m_min[i],
      rainChancePercent: data.daily.precipitation_probability_max[i],
    })),
  }
}
