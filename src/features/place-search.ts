import { supabase } from '../lib/supabase';

export type PlaceSearchResult = {
  id: string;
  name: string;
  category?: string;
  roadAddress: string;
  address?: string;
  latitude: number;
  longitude: number;
  kakaoPlaceUrl?: string;
  phone?: string;
};

export const RECOMMENDED_PLACES: PlaceSearchResult[] = [
  { id: 'starfield-goyang', name: '스타필드 고양', category: '쇼핑몰', roadAddress: '경기 고양시 덕양구 고양대로 1955', address: '동산동 370', latitude: 37.6469, longitude: 126.8947 },
  { id: 'ikea-goyang', name: '이케아 고양점', category: '가구·인테리어', roadAddress: '경기 고양시 덕양구 권율대로 420', address: '도내동', latitude: 37.629, longitude: 126.863 },
  { id: 'ilsan-lake-park', name: '일산호수공원', category: '공원', roadAddress: '경기 고양시 일산동구 호수로 595', latitude: 37.659, longitude: 126.768 },
];

let pendingPlaceSelection: PlaceSearchResult | null = null;

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<PlaceSearchResult[]> {
  const keyword = query.trim();
  if (!keyword) return [];
  if (keyword.length < 2 || keyword.length > 80) throw new Error('검색어는 2~80자로 입력해 주세요.');

  const { data, error } = await supabase.functions.invoke<{ places: PlaceSearchResult[] }>('place-search', {
    body: { query: keyword }, signal, timeout: 14000,
  });
  if (error) {
    const status = error.context?.status;
    if (status === 401) throw new Error('로그인 후 다시 검색해 주세요.');
    if (status === 429) throw new Error('검색 요청이 많습니다. 잠시 후 다시 시도해 주세요.');
    throw new Error('잠시 후 다시 검색해 주세요.');
  }
  if (!Array.isArray(data?.places)) throw new Error('장소 목록을 불러오지 못했습니다.');
  return data.places;
}

export function setPendingPlaceSelection(place: PlaceSearchResult) {
  pendingPlaceSelection = place;
}

export function consumePendingPlaceSelection() {
  const selection = pendingPlaceSelection;
  pendingPlaceSelection = null;
  return selection;
}
