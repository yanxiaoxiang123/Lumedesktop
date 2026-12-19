// Weather city-id validation shared with the bridge and command table.
export const isGeoWeatherCity = value => typeof value === 'string' && /^geo-[1-9][0-9]{0,9}$/.test(value);
