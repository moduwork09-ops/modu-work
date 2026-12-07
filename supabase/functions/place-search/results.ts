type KakaoPlaceDocument = {
  id?: unknown;
  place_name?: unknown;
  category_name?: unknown;
  category_group_name?: unknown;
  road_address_name?: unknown;
  address_name?: unknown;
  x?: unknown;
  y?: unknown;
  place_url?: unknown;
  phone?: unknown;
};

type KakaoPlaceResponse = {
  documents?: unknown;
};

export function mapPlaces(payload: KakaoPlaceResponse) {
  if (!Array.isArray(payload?.documents)) throw new Error('invalid upstream response');
  return (payload.documents as KakaoPlaceDocument[]).slice(0, 15).flatMap((document) => {
    if (!document) return [];
    const latitude = typeof document.y === 'string' && document.y.trim() ? Number(document.y) : Number.NaN;
    const longitude = typeof document.x === 'string' && document.x.trim() ? Number(document.x) : Number.NaN;
    if (typeof document.id !== 'string'
      || typeof document.place_name !== 'string'
      || !document.place_name.trim()
      || !Number.isFinite(latitude)
      || Math.abs(latitude) > 90 || Math.abs(longitude) > 180
      || !Number.isFinite(longitude)) return [];

    const roadAddress = typeof document.road_address_name === 'string' && document.road_address_name
      ? document.road_address_name
      : typeof document.address_name === 'string' ? document.address_name : '';

    return [{
      id: document.id,
      name: document.place_name,
      category: typeof document.category_name === 'string' && document.category_name
        ? document.category_name
        : typeof document.category_group_name === 'string' ? document.category_group_name : undefined,
      roadAddress,
      address: typeof document.address_name === 'string' ? document.address_name : undefined,
      latitude,
      longitude,
      kakaoPlaceUrl: typeof document.place_url === 'string' && /^https?:\/\/place\.map\.kakao\.com\/[0-9]+$/.test(document.place_url) ? document.place_url : undefined,
      phone: typeof document.phone === 'string' ? document.phone : undefined,
    }];
  });
}
