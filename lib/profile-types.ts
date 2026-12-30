// 👤 بيانات «بروفايلي» للواجهة - "my profile" for the UI
export interface MyProfileData {
  id: string; // username أو "rep:<id>" - a username or "rep:<id>"
  login: string; // اسم الدخول (مبيتغيرش) - the login name (never changes)
  name: string; // الاسم اللي بيظهر، فاضي = اسم الدخول - the display name; empty = the login name
  phone: string;
  job: string; // 💼 الوظيفة (الأدمن بيكتبها) - the job title (written by an admin)
  photo: string | null;
  games: boolean; // 🎮 الألعاب مفتوحاله - the games are open for them
  uploaded: boolean; // صورة أو أفاتار مختار (مش الأصلية) - a chosen photo or avatar (not the original one)
}
