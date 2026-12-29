// 👤 بيانات «بروفايلي» للواجهة - "my profile" for the UI
export interface MyProfileData {
  id: string; // username أو "rep:<id>" - a username or "rep:<id>"
  login: string; // اسم الدخول (مبيتغيرش) - the login name (never changes)
  name: string; // الاسم اللي بيظهر، فاضي = اسم الدخول - the display name; empty = the login name
  phone: string;
  photo: string | null;
  uploaded: boolean; // صورة أو أفاتار مختار (مش الأصلية) - a chosen photo or avatar (not the original one)
}
