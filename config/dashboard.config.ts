// ملف إعدادات الداشبورد - غير الأرقام هنا عشان تغير المظهر
// Dashboard settings file - edit the numbers here to change the dashboard appearance

import { CASUARINA_OLD } from "../lib/casuarina";
import { EXTRA_REPS } from "./extra-reps";
import type {
  ConfigKiln,
  ConfigPackagedProduct,
  ConfigPackagingItem,
  ConfigPage,
  ConfigSack,
  ConfigVariant,
  ConfigWoodSubType,
  ConfigWoodType,
  ConfigErpField,
  ConfigErpSource,
  ConfigErpBatches,
  ConfigBatchType,
  ConfigErpCharity,
  ConfigErpStockMap,
  ConfigAttendanceSection,
  HomeTileConfig,
} from "@/lib/types";

// ===== أنواع الخشب (الفحم): لون وأيقونة كل نوع - wood (charcoal) types: each one's color and icon =====
// القايمة دي هي production.types وهي نفسها erp.batches.types (الترتيب والأسامي التانية "aliases").
// الأيقونة: "orange" برتقانة بورقة، "mango" مانجاية، "guava" جوافة (نصها مقطوع)، "grill" شواية بنار (الجازوارينا للشوي).
// أي نوع مش في القايمة بيظهر بنقطة رمادي (defaultTypeColor). اللون بالشكل "#RRGGBB"
// This list is production.types and also erp.batches.types (order and alternative spellings). Icons: "orange",
// "mango", "guava" (half cut), "grill" (a grill with a flame: جازوارينا is for grilling). Unknown types get a gray dot
const PRODUCTION_TYPES: ConfigBatchType[] = [
  { label: "برتقال", color: "#F97316", icon: "orange" }, // برتقالي - orange
  { label: "مانجا", aliases: ["مانجو"], color: "#FACC15", icon: "mango" }, // أصفر - yellow
  { label: "جازوارينا", aliases: CASUARINA_OLD, color: "#22C55E", icon: "grill" }, // أخضر - green
  { label: "جوافة", color: "#F43F5E", icon: "guava" }, // أحمر وردي - pink red
];
const DEFAULT_TYPE_COLOR = "#9CA3AF"; // نوع مش معروف: نقطة رمادي - an unknown type: a gray dot

// 📦 رصيد المعبأ = المخزن ده بس (من غير «تحت التسوية» ولا العربيات) - the packaged balance = this warehouse only (not the settlement one or the vans)
const PACKING_WAREHOUSE = "مخزن منتج تام - تعبئة - AC";

export const dashboardConfig = {
  // ============================================================
  // 👤 دخول الداشبورد: اسم مستخدم + باسورد لكل واحد (الباسوردات في متغير البيئة DASHBOARD_USERS على Vercel بس:
  // JSON {"username":"password"}، عمرها ما بتتكتب هنا). هنا الصلاحيات بس (مش سر):
  // - "ALL" = كل الشاشات وكل الأزرار (زي الدخول الرئيسي القديم)
  // - قايمة شاشات = الشاشات دي بس، وجواها الحاجات العادية (مش أزرار الفلوس: التصفير، تغيير طريقة الدفع، تعديل الفاتورة،
  //   مسح طلبات التحويل، تأكيد التحويل الآجل). الشاشات (ids كروت الرئيسية): main = الحضور، treasury = الخزنة الرئيسية،
  //   wallets = انستا والمحافظ، debtors = المدينون المتنوعون، charity = الصدقات، suppliers = الموردين،
  //   production = الإنتاج والأفران، stock = أرصدة المخازن، sales = مبيعات المناديب، customers = العملاء،
  //   month = ملخص الشهر، whatsapp = واتساب
  // - admins = أدمن تاني: نفس تحكم الأدمن في كل حاجة ما عدا صلاحيات الأدمن الأساسي (وبيتغير من المستخدمين والصلاحيات)
  // - admin = الأدمن الأساسي (واحد بس): كل حاجة + الصفحة 9 «🛡️ سجل العمليات» (والإلغاء في ERPNext من هناك بس)
  // Dashboard logins: a username + password each (passwords only in the DASHBOARD_USERS env var on Vercel, JSON
  // {"username":"password"}, never here). Only the permissions live here (not secret): "ALL" = every screen and button;
  // a list = those screens only, with their normal actions but no money actions. admins = second admins: the same control
  // except over the primary admin's own permissions (changeable on the users tab). admin = the primary administrator: all +
  // page 9 «🛡️ سجل العمليات» (the only place that may cancel in ERPNext)
  // ============================================================
  users: {
    admin: "ziyad",
    admins: ["moaaz"] as string[],
    // ✏️ القديم ← الجديد: الاسمين بيدخلوا على نفس الحساب، واللي متسجل بالقديم بيظهر بالجديد - old → new: both sign in to one account
    renamed: { moaz: "moaaz" } as Record<string, string>,
    // صورة + لقب الأدمن في الهيدر (لو الصورة مش موجودة: أفاتار عادي) - the admin's photo + title in the header
    adminProfile: { photo: "/admin/ziyad.jpg", title: "Administrator", name: "ENG: Ziyad Awad" },
    access: {
      ziyad: "ALL",
      hamada: "ALL",
      moaaz: "ALL",
      youssef: "ALL",
      ashraf: "ALL",
      enas: ["main"], // الحضور
      fatma: ["customers", "sales", "stock", "wallets"], // العملاء، مبيعات المناديب، أرصدة المخازن، انستا والمحافظ
      mai: ["customers", "sales", "stock", "wallets"], // العملاء، مبيعات المناديب، أرصدة المخازن، انستا والمحافظ
      aya: ["wallets", "stock", "suppliers"], // انستا والمحافظ، أرصدة المخازن، الموردين
    } as Record<string, "ALL" | string[]>,
    // الباسورد القديم الواحد (DASHBOARD_PASSWORD) شغال لحد ما يتشال: صلاحيات كاملة (مش أدمن) ويتسجل "legacy"
    // The old single password (DASHBOARD_PASSWORD) keeps working until removed: full access (not admin), logged "legacy"
    legacyPassword: true,
    // 💰 بس دول اللي يورّدوا للخزينة الرئيسية (⬆️ توريد من خزنة مندوب) ويأكدوا فودافون كاش / انستاباي المناديب (📥)
    // Only these may move money into the main treasury (⬆️ توريد from a rep's box) and confirm reps' wallet receipts (📥)
    treasurers: ["ziyad", "hamada"],
    // ⚙️ صفحة «إدارة المصنع»: الأدمن بيتحكم، ودول بيشوفوا بس (السيرفر بيرفض أي كتابة منهم)
    // The "إدارة المصنع" page: the admin controls it; these only view it (the server refuses their writes)
    managers: ["ashraf", "hamada", "moaaz"],
  },

  // ============================================================
  // الحضور: كل قسم بأكواد البصمة (Attendance Device ID في ERPNext)
  // Attendance: each section by device code (ERPNext Employee "Attendance Device ID")
  // - اكتب الكود لوحده (193) أو من لحد كده [1001, 1014] (الاتنين داخلين)
  // - اسم وحضور كل موظف من ERPNext: حاضر = بصمة النهارده أو Present / Half Day / Work From Home،
  //   إجازة = On Leave (مش بتتحسب في النسبة)، غائب = Absent أو مفيش لا بصمة ولا حضور
  // - أي حد حاضر النهارده وكوده مش هنا (أو مالوش كود) بيتحط لوحده في "عمال يومية"
  // - وأي موظف Active مالوش قسم (لا بالكود ولا بالفرع) والـ ctc بتاعه <= salaries.dailyRateMaxCtc بيتحط في
  //   "عمال يومية" على طول، حتى قبل أول بصمة (فالعامل الجديد مش محتاج يتكتب كوده هنا)
  // - Active employees only; anyone present today whose code isn't listed (or has none) goes to "عمال يومية";
  //   so does any Active employee with no section (by code or branch) whose ctc <= salaries.dailyRateMaxCtc,
  //   even before his first punch (a new daily worker needs no config change)
  // ============================================================
  attendance: {
    sections: {
      management: { label: "الإدارة", codes: [193, [1001, 1014]] } as ConfigAttendanceSection, // حضور الإدارة
      // مصنع إنتاج - 3 كروت فرعية جوه "حضور عمال" - production factory, 3 sub-cards inside the workers card
      production: { label: "عمال إنتاج", codes: [[1015, 1026]] } as ConfigAttendanceSection, // مصنع إنتاج — عمال إنتاج
      workshop: { label: "ورشة", codes: [[1027, 1029]] } as ConfigAttendanceSection, // مصنع إنتاج — ورشة
      operators: { label: "أوبريتر", codes: [[1040, 1045]] } as ConfigAttendanceSection, // مصنع إنتاج — أوبريتر
      packing: { label: "عمال تعبئة", codes: [[1030, 1039]] } as ConfigAttendanceSection, // عمال تعبئة
      daily: {
        label: "عمال يومية",
        codes: [
          [1055, 1060],
          1066, // احمد ابراهيم (ميجا) — HR-EMP-00209
        ],
      } as ConfigAttendanceSection, // عمال يومية (+ أي حاضر مالوش قسم، + salaries.dailyRateMaxCtc)
      // كروت لوحدها برّه "حضور عمال" ومش داخلة في إجمالي العمال - separate cards, not in the workers total
      drivers: { label: "سواقين", codes: [[1046, 1048]] } as ConfigAttendanceSection, // سواقين
      reps: { label: "مناديب", codes: [[1049, 1054]] } as ConfigAttendanceSection, // مناديب
      guards: { label: "غفر", codes: [[1061, 1063]] } as ConfigAttendanceSection, // غفر
      // خارج البصمة: مالوش أكواد، الناس فيه من outsideBiometric تحت - no codes: its people come from outsideBiometric
      outside: { label: "خارج البصمة", codes: [] } as ConfigAttendanceSection, // خارج البصمة
    },
    // ===== خارج البصمة: موظفين مش على جهاز البصمة (Employee ID ← الطريقة) =====
    // - "fixed": حاضر دايما، وبياخد مرتبه كامل حتى لو غاب (عمره ما بيتخصم منه غياب)
    // - "default_present": حاضر كل يوم شغل من غير بصمة، وغائب بس لو الـ HR سجّل له Attendance بحالة Absent اليوم ده
    //   (On Leave = إجازة)
    // - مش بيتحسبوا في أي قسم تاني، وعمرهم ما بيظهروا في "مبصمش النهارده"
    // ===== Outside the biometric: employees not on the device (Employee ID -> mode) =====
    // - "fixed": always present, full salary even when absent (never an absence deduction)
    // - "default_present": present every working day with no punch; absent only when HR submits an Attendance
    //   with status Absent for that day (On Leave = leave)
    // - never counted in any other section, never listed as "not punched today"
    outsideBiometric: {
      "محمد عبدالمقصود محمد": "fixed", // محمد عبدالمقصود محمد - سواق (كود 1046)
      "فضل عمرو فضل": "default_present", // فضل عمرو فضل
      "صلاح عبدالراحمن": "default_present", // صلاح محمد عبدالرحمن — برّه المصنع
      "إسماعيل السيد إسماعيل": "fixed", // الحاج أشرف عوض — رئيس مجلس الإدارة
    } as Record<string, "fixed" | "default_present">,
    // اسم العرض بدل اسم ERPNext (Employee ID ← الاسم) في الكروت واللوحات والمرتبات وكشف الإكسيل.
    // لوحة التفاصيل بتكتب اسم ERPNext تحته في سطر صغير
    // Display name instead of the ERPNext name (Employee ID -> name) on cards, panels, salaries and the Excel sheet;
    // the details panel shows the ERPNext name under it in a small line
    displayNames: {
      "إسماعيل السيد إسماعيل": "الحاج أشرف عوض", // الحاج أشرف عوض — رئيس مجلس الإدارة
    } as Record<string, string>,
    // مستبعدين من الحضور خالص (مش حاضر ولا غائب ولا في أي إجمالي) - اكتب Employee ID من ERPNext
    // Excluded from attendance entirely (not present, not absent, in no total) - ERPNext Employee IDs
    excludedEmployees: [
      "HR-EMP-00197", // عيد صقر (كود 1027)
      "HR-EMP-00201", // فاطمة محمد هاشم (كود 1057)
      "احمد حمدي ابراهيم", // احمد حمدي ابراهيم (كود 1059)
      // محمد عبدالمقصود محمد (سواق، كود 1046) اتنقل لـ "خارج البصمة" (outsideBiometric) - moved to outsideBiometric
    ],
    factoryLabel: "مصنع إنتاج", // اسم الكارت اللي فيه عمال إنتاج والورشة والأوبريتر - factory card name
    // الفرع (Branch في ERPNext) ← القسم: بيتستخدم بس لو كود البصمة مش في الجدول فوق أو فاضي
    // (اللي كوده فاضي بيتحط بالفرع بس لو حاضر النهارده، عشان الغايبين من غير كود ميملوش الكروت)
    // لو لا الكود ولا الفرع اتطابقوا، الحاضر بيروح "عمال يومية" زي الأول
    // الأسامي بتتطابق بعد التوحيد (أ/إ/آ = ا، ة = ه، ى = ي، والمسافات) فـ"مصنع الإنتاج" = "مصنع الانتاج"
    // عشان تضيف فرع: "اسم الفرع": "اسم القسم" (management / production / workshop / operators / packing / daily / drivers / reps / guards / outside)
    // Branch -> section, used only when the device code is empty or not in the table above
    branchSections: {
      "مصنع التعبئة": "packing", // مصنع التعبئة ← عمال تعبئة
      "مصنع الإنتاج": "production", // مصنع الإنتاج ← مصنع إنتاج / عمال إنتاج
    } as Record<string, string>,
    // ===== القسم من البايو (أول قاعدة، قبل كود البصمة والفرع) =====
    // ملف الموظف في ERPNext ← تاب Profile ← Bio / Cover Letter: لو فيه اسم قسم أو كلمة من دول، الموظف بيروح القسم ده
    // - بيتشال الـ HTML وبيتوحد العربي (أ/إ/آ = ا، ة = ه، ى = ي، والمسافات) قبل المقارنة، فـ"الغفر" = "غفر"
    // - اسم القسم نفسه (label) بيتطابق لوحده، والكلمات هنا زيادة عليه
    // - لو أكتر من كلمة اتطابقت، الأطول هي اللي بتكسب ("عمال يوميه" قبل "يوميه")
    // - لو البايو مفيهوش ولا كلمة: القواعد القديمة (كود البصمة ← الفرع ← قاعدة اليومية)
    // - "خارج البصمة" من البايو = default_present (حاضر إلا لو اتسجل Absent)، إلا لو مكتوب في outsideBiometric فوق
    // ===== Section from the bio (FIRST rule, before the device code and the branch) =====
    // Employee -> Profile tab -> Bio / Cover Letter: a section label or one of these words puts him in that section
    // (HTML stripped, Arabic normalized; the longest match wins; no match -> the old rules)
    bioSections: {
      management: ["اداره", "الاداره"], // الإدارة
      production: ["انتاج", "عمال انتاج"], // عمال إنتاج
      workshop: ["ورشه"], // ورشة
      operators: ["اوبريتر", "اوبراتور"], // أوبريتر
      packing: ["تعبئه", "تعبيه"], // عمال تعبئة
      drivers: ["سواق", "سائق"], // سواقين
      reps: ["مندوب", "مناديب"], // مناديب
      daily: ["يوميه"], // عمال يومية
      guards: ["غفر", "غفير"], // غفر
      outside: ["خارج البصمه"], // خارج البصمة
    } as Record<string, string[]>,

    // ===== تفاصيل الحضور (الضغط على كارت حضور) - attendance details (click an attendance card) =====
    // أول يوم البصمة اشتغلت فيه (أول Employee Checkin في ERPNext). الأيام اللي قبله مش بتتحسب حضور ولا غياب
    // First day of the biometric (the first Employee Checkin in ERPNext); earlier days count as neither present nor absent
    trackingStartDate: "2026-10-28",
    // ✏️ نوع الإجازة في ERPNext لما الأدمن يسجلها بضغطة - the ERPNext leave type when an admin marks a leave in one tap
    manualLeaveType: "Leave Without Pay",
    // أيام الإجازة الأسبوعية (بالإنجليزي): مش بتتحسب غياب ولا حضور. مثال يومين: ["Friday", "Saturday"]
    // Weekly day(s) off (English day names): never counted as absent or present
    weeklyOff: ["Friday"] as string[],
    // نص يوم: لو الموظف بصم بصمة واحدة بس في اليوم وكانت قبل الساعة دي = نص يوم غياب (في المرتب، والتقويم بيعلّم عليه)
    // النهارده مش بيتحسب نص يوم لأن اليوم لسه مخلصش. Attendance بحالة "Half Day" = نص يوم برضه
    // Half day: a single punch that day before this time = half a day absent (salary; marked on the calendar).
    // Today never counts (the day isn't over). An Attendance marked "Half Day" also counts as half
    // ⚠️ مقفول دلوقتي: من 28/10 لـ 8/11 ‏82% من أيام الموظفين فيها بصمة واحدة بس (معظمهم مش بيبصموا انصراف)،
    // فلو اشتغل هيخصم نص يوم من أغلب الناس كل يوم. خليه true لما البصمة تبقى حضور + انصراف
    // OFF for now: 82% of employee-days (Oct 28 - Nov 8) have a single punch (most never punch out), so it would
    // dock half a day from almost everyone. Set true once people punch in and out
    halfDay: { enabled: false, singlePunchBefore: "12:00" },
  },

  // ============================================================
  // المرتبات (جوه لوحة تفاصيل الحضور بس، بزرار "💰 المرتب") - للإدارة، قراية بس من ERPNext
  // Salaries (only inside the attendance details panel, behind the "💰 المرتب" button) - read-only
  // - عمرها ما بتظهر على الشاشة الرئيسية ولا في اللف، وبتتجاب من /api/salaries بس لما الزرار يتداس
  // - الأجر الشامل = base + custom_allowance من آخر Salary Structure Assignment (نفس معادلة Ts في ERPNext)،
  //   ولو مفيش هيكل: Cost to Company (ctc) من ملف الموظف. ولو الاتنين موجودين ومختلفين بيظهر تحذير
  // - المرتب لحد النهارده = (الشامل ÷ daysPerMonth) × الأيام المحسوبة − خصم الغياب. الشهر 30 يوم مهما كان طوله، فالشهر الكامل = الشامل بالظبط
  //   (أيام الجمعة اللي في الكشف الورق مش متسجلة في ERPNext)
  // - خصم الغياب = الشامل ÷ daysPerMonth × أيام الغياب (من البصمة، بنفس قواعد لوحة الحضور + نص اليوم فوق؛
  //   الإجازة في غير يوم الجمعة بتتخصم زي الغياب، والجمعة عمرها ما بتتحسب غياب)
  // - السلف = Loan Disbursement على advancesAccount للموظف الشهر ده (من GL Entry)
  //   + Employee Advance المدفوعة الشهر ده (لو اليوزر يقدر يقراها)
  // - قسط القرض = Loan Repayment على نفس الحساب الشهر ده لسلف اتصرفت قبل الشهر ده (سلف الشهر نفسه محسوبة فوق)
  // - الإضافات والخصومات = كل Additional Salary متسجلة (submitted) والـ payroll_date في الشهر ده:
  //   Earning بتتزود و Deduction بتتخصم، وبتدخل في "المرتب لحد النهارده" و"الصافي المتوقع"
  // - Salary Adjustment (DocType مخصوص، submitted بس): مكافأة بتتزود، خصم بيتخصم (اللي تاريخها في الشهر ده)،
  //   والقسط بيتخصم monthly_installment كل شهر من شهر تاريخه لحد ما total_amount يخلص (آخر شهر الباقي بس)
  // - الإضافي = كل إضافي (Salary Adjustment، submitted) تاريخه في الشهر ده، اتصرف ولا لأ (حقل paid مش بيتقري)؛
  //   مش داخل في "المرتب النهائي"، و"الإجمالي مع الإضافي" = المرتب النهائي + الإضافي
  // - عمال اليومية: اليومية من ملف الموظف (dailyRateField). العامل يبقى يومية لو اليومية > 0 ومالوش مرتب شهري
  //   (أو هيكله من dailyStructures، أو في قسم عمال يومية من غير مرتب). المرتب النهائي = أيام الحضور × اليومية
  //   − الخصومات (خصم Salary Adjustment الشهر ده) + المكافآت. أيام الحضور = نفس قواعد الحضور (نص اليوم = 0.5)
  // - لحد النهارده = الشامل ÷ 30 × الأيام اللي عدّت − الغياب − الخصومات (خصم + سلف) − قسط الشهر + المكافآت
  // - الصافي المتوقع = الشامل − الغياب − الخصومات − قسط الشهر + المكافآت
  //   Salary Adjustment (custom, submitted only): مكافأة added, خصم subtracted (dated this month); قسط subtracts
  //   monthly_installment every month from the month of its date until total_amount is paid. إضافي is paid in cash:
  //   overtime = every إضافي dated this month (paid or not); never in the final salary, added in "total with overtime".
  //   Daily workers: rate from Employee.<dailyRateField>; final = present days × rate − خصم + مكافأة (this month)
  // - التأمينات: مش متسجلة في ERPNext بشكل يتقري = 0 ومكتوب "يدوي"
  // Salary = base + custom_allowance of the latest assignment; absence = salary / daysPerMonth × absent days
  // (biometric, same rules as the attendance panel); advances = Loan Disbursements on advancesAccount this month;
  // (+ paid Employee Advances when readable); loan installment = Loan Repayments this month of loans disbursed before
  // this month; every submitted Additional Salary with payroll_date this month: Earning added, Deduction subtracted;
  // insurance = manual
  // ============================================================
  salaries: {
    daysPerMonth: 30,
    // هياكل المرتبات اللي معناها عامل يومية (اليومية حسابها خارجي) - structures that mean a daily worker
    dailyStructures: ["عمال يومية"] as string[],
    // هيكل المرتب الشهري (للي مالوش هيكل قبل كده) - the monthly structure (for someone who never had one)
    monthlyStructure: "Company Structure",
    // حقل اليومية في ملف الموظف (Employee) - the daily rate field on Employee
    dailyRateField: "custom_اليومية",
    // بدل الجمعة: الجمعة إجازة أسبوعية، واللي يشتغلها (بصمة واحدة على الأقل أو Attendance حاضر) بياخد يوم زيادة
    // فوق مرتبه: بدل الجمعة = عدد الجمع × (الأجر الشامل ÷ fridayDayRateDivisor)، ونص اليوم (نفس قاعدة halfDay) = 0.5.
    // بيتزود على المرتب النهائي (والإجمالي مع الإضافي) ومالوش دعوة بالغياب (الجمعة عمرها ما بتتحسب غياب).
    // للشهريين بس: خارج البصمة "fixed" مش داخلين، وعمال اليومية الجمعة عندهم يوم عادي × اليومية (من غير دبل)
    // Friday pay: Friday is the weekly holiday; working it (a punch or a Present Attendance) earns an extra day on top
    // of the salary: count × (salary ÷ fridayDayRateDivisor), half day = 0.5. Added to the final salary, never to
    // absence. Monthly staff only: "fixed" outside-the-biometric excluded; daily workers get it as a normal day
    fridayWorkPay: true,
    fridayDayRateDivisor: 30,
    // أقصى ctc (Cost to Company في ملف الموظف) لعامل يومية: الموظف اللي مالوش قسم (لا كود ولا فرع) والـ ctc بتاعه
    // أقل من أو يساوي ده بيتحط في "عمال يومية" تلقائي حتى قبل أول بصمة. 0 = اللي مالوش مرتب شهري بس
    // The highest ctc of a daily worker: an employee with no section (no code, no branch) and ctc <= this goes to
    // "عمال يومية" automatically, even before his first punch. 0 = only those with no monthly salary
    dailyRateMaxCtc: 0,
    // عمال اليومية بيتقبضوا كاش يوم dailyPayDay عن الأسبوع اللي فات كله (من dailyWeekStart لليوم اللي قبله)
    // يعني السبت بيقبضوا من السبت اللي قبله للجمعة. الجمعة بتتحسب بس لو بصم فعلا، ونص اليوم = 0.5
    // عمود "مستحق هذا الأسبوع": يوم القبض كله (لحد 23:59) بيفضل يعرض الأسبوع اللي خلص (اللي بيتقبض النهارده)،
    // ومن اليوم اللي بعده بيبدأ الأسبوع الجديد (من يوم القبض) من الصفر
    // "مستحق هذا الأسبوع": all of pay day (until 23:59) still shows the week that just ended (paid that day);
    // from the next day the new week (starting on pay day) starts from zero
    // إضافي الشهريين بيتقبض كاش بنفس الأسبوع ونفس القاعدة (عمود "إضافي هذا الأسبوع")، ومش داخل في المرتب النهائي
    // Monthly staff overtime is paid in cash on the same week and rule ("إضافي هذا الأسبوع"), never in the final salary
    // Daily workers are paid in cash on dailyPayDay for the previous full week (dailyWeekStart → the day before it):
    // Saturday pays Saturday → Friday. A Friday counts only when he actually punched; half day = 0.5
    dailyPayDay: "Saturday",
    dailyWeekStart: "Saturday",
    advancesAccount: "1620 - سلف الموظفيين - AC", // حساب سلف الموظفين - employee advances account
    // مكونات Additional Salary: أي مكون مش مكتوب هنا قيمته فلوس على طول، والإشارة من نوعه (Earning + / Deduction −)
    // Additional Salary components: any component not listed here is a direct amount; the sign comes from its type
    additionalSalary: {
      // المبلغ عدد أيام: × الشامل ÷ الرقم ده (زي معادلات ERPNext) - the amount is a number of days: × Ts / this number
      dayComponents: {
        "عدد ايام الاضافي": 30,
        "عدد ايام الجزاء": 30,
        "عدد ايام الجزاء عمال يومية": 6,
      } as Record<string, number>,
      // المبلغ عدد ساعات: × الأساسي ÷ 30 ÷ 8 (زي ERPNext) - the amount is a number of hours: × base / 30 / 8
      hourComponents: ["عدد ساعات التأخير"] as string[],
      // متتحسبش: الغياب بيتخصم من البصمة فوق (عشان ميتخصمش مرتين) - skipped: absence already comes from the fingerprint
      skipComponents: ["عدد ايام الغياب", "قيمة الغياب", "عدد ايام الغياب عمال يومية", "قيمة الغياب عمال يومية"] as string[],
      // الاسم اللي بيظهر في اللوحة (غير كده بيظهر اسم المكون) - short label shown in the panel (else the component name)
      labels: {
        "عدد ايام الاضافي": "إضافي",
        "قيمة الاضافي": "إضافي",
        "عدد ايام الجزاء": "جزاء",
        "قيمة الجزاء": "جزاء",
        "عدد ساعات التأخير": "تأخير",
        "قيمة ساعات التأخير": "تأخير",
        "حوافز": "حوافز",
        "ضريبة شهرية": "ضريبة",
      } as Record<string, string>,
    },
    cacheSeconds: 0, // 0 = من غير كاش: أي تعديل في ERPNext يظهر على طول - 0 = no cache: ERPNext edits show at once
  },

  // ============================================================
  // الربط مع ERPNext - كل رقم بنختار هو جاي منين
  // ERPNext link - choose where each number comes from
  // source: "erp" = من ERPNext، source: "manual" = من الأرقام اللي في الجزء الأول تحت
  // لو ERPNext وقع بيفضل يظهر آخر رقم اتجاب، ولو مفيش يظهر رقم الكونفج، وتظهر علامة "غير متصل"
  // If ERPNext fails the last good value stays (or the config value), and the "غير متصل" badge shows
  // ============================================================

  erp: {
    // 👤 حقل Data في ERPNext بيتملي باليوزر في كل مستند من الداشبورد / التطبيقات (Payment Entry / Journal Entry / Stock Entry /
    // Sales Invoice). null = لسه مش متعمل (يوزر الداشبورد مالوش صلاحية Customize Form) — بعد ما يتعمل اكتب اسمه هنا (مثلا
    // "app_user"). الملاحظة بتبدأ بـ «[اليوزر]» في الحالتين. A Data field in ERPNext filled with the username on every
    // document the apps create; null = not created yet (the dashboard user can't Customize Form) — set its fieldname here once
    // it exists. The remark starts with «[username]» either way
    appUserField: null as string | null,
    // كل 60 ثانية الشاشة بتجيب البيانات الجديدة من غير ما الصفحة تعمل reload (الشاشة الكاملة بتفضل شغالة)
    // والتاب المستخبي أو صفحة مش ظاهرة (IT / الإنتاج) مبيسألش خالص - a hidden tab or an off-screen page never polls
    // Every 60 s the screen fetches fresh data without reloading the page (fullscreen stays on)
    refreshSeconds: 60,
    // السيرفر (والـ CDN) بيكلم ERPNext مرة واحدة بالكتير كل الثواني دي (أقل حاجة 60 عشان حد Vercel Hobby)
    // The server (and the CDN) calls ERPNext at most once per this many seconds (60 minimum: Vercel Hobby limits)
    cacheSeconds: 60,

    treasury: {
      balance: { source: "erp", account: "1110 - الخزينة - AC" } as ConfigErpField, // رصيد الخزنة
      // الوارد = مجموع المدين والمنصرف = مجموع الدائن من GL Entry للحساب ده النهارده
      // incoming = sum(debit), outgoing = sum(credit) from today's GL Entry for this account
      incomingToday: { source: "erp", account: "1110 - الخزينة - AC" } as ConfigErpField, // الوارد النهارده
      outgoingToday: { source: "erp", account: "1110 - الخزينة - AC" } as ConfigErpField, // المنصرف النهارده
    },
    // الحضور دايما من ERPNext - التقسيم بالأكواد في attendance.sections فوق
    // Attendance always comes from ERPNext - sections by device code in attendance.sections above

    // الأفران = كل Workstation اسمه بيبدأ بـ "فرن" (مترتبين بالرقم)، فلو اتضاف "فرن 7" في ERPNext بيظهر لوحده
    // الحالة: Production = شغالة، Maintenance / Problem = صيانة، أي حاجة تانية (Off / Idle / Setup / فاضي) = متوقفة
    // لو ERPNext وقع بيفضل آخر نتيجة نجحت، ولو مفيش قايمة data.kilns تحت
    // Kilns = every Workstation whose name starts with "فرن", sorted by number; new ones appear automatically.
    // Production = working, Maintenance / Problem = maintenance, anything else = stopped.
    // ERPNext down: last good result, else the data.kilns list below
    kilns: { source: "erp" } as ConfigErpSource,

    // الإنتاج والأفران (الصفحة 2 + كارت "إنتاج النهارده" في الرئيسية) - بيتحدث كل production.refreshSeconds
    // خروج طرحات = سجلات "Kiln Exit": سجل لكل طرحة، فيه نوع الفحم (charcoal_type: برتقال / مانجا / جازوارينا / جوافة)
    // والفرن (kiln = Workstation) ووقت الخروج (exit_time) والوزن بالكيلو (weight_kg). النهارده / الشهر بتوقيت القاهرة
    // فالأرقام بتتصفر لوحدها. السجلات الملغية (Cancelled) مش بتتعد. سجل من غير وزن (القديم) بيتعد طرحة
    // ويتكتب "بدون وزن" ومش بيدخل في الأطنان ولا متوسط الوزن
    // يوزر الداشبورد لازم يبقى ليه صلاحية Read على Kiln Exit، وإلا الصفحة تكتب "غير متصل"
    // لو ERPNext وقع بيفضل آخر رقم نجح مع "غير متصل"، ولو مفيش الكارت يكتب "غير متصل" (مش أصفار)
    // Production: "Kiln Exit" records (one per batch) with charcoal_type, kiln, exit_time and weight_kg.
    // Today / this month are in Cairo time. A record with no weight (old ones) counts as a batch, shows
    // "بدون وزن" and is left out of the tons and the average weight. On failure the last good result stays
    // with a "غير متصل" badge, else "غير متصل" (never fake zeros)
    batches: {
      source: "erp",
      exitsDoctype: "Kiln Exit", // سجل لكل ترول (الطرحة = 2 أو 3 ترولات بنفس batch_id)
      typeField: "charcoal_type", // نوع الفحم (Select) - the charcoal type field
      // الوزن بالكيلو (Float). لو الحقل لسه مش موجود في الـ DocType كل الطرحات بتبقى "بدون وزن" لحد ما يتضاف
      // Weight in kg (Float). While the DocType has no such field every batch shows "بدون وزن" until it is added
      weightField: "weight_kg",
      // ممتلئ / فاضي / الترول / الغرفة (بتظهر في تفاصيل الطرحة). أي حقل مش موجود في الـ DocType بيتساب فاضي
      // Full / empty / trolley / room (shown in the exit details). A field the DocType lacks is simply left empty
      fullWeightField: "gross_kg", // الوزن ممتلئ (كجم)
      emptyWeightField: "وزن_الترول_الفاضي_كجم", // وزن الترول الفاضي (كجم) - اسم الحقل في ERPNext عربي
      trolleyField: "trolley",
      roomField: "room",
      // الطرحة: batch_id (Data "الطرحة") بيربط ترولات نفس الطرحة، وbatch_size (Int "عدد الترولات") 2 أو 3
      // السجلات اللي من غيرهم (القديمة) بتتجمع بقاعدة production.batchWindowMinutes / maxTrolleysPerBatch
      // The batch: batch_id (Data) links the trolleys of one batch, batch_size (Int) = 2 or 3.
      // Records without them (older ones) are grouped by the production.batchWindowMinutes / maxTrolleysPerBatch rule
      batchIdField: "batch_id",
      batchSizeField: "batch_size",
      // الأنواع بتتقري من خيارات charcoal_type في الـ DocType نفسه، فأي نوع جديد بيظهر لوحده بـ defaultTypeColor
      // واللي هنا بيحدد الترتيب واللون للأنواع المعروفة (الأسامي بتتطابق بعد توحيد الحروف: ة = ه، أ = ا ...)
      // Types are read from the DocType's charcoal_type options, so a new option shows up on its own with
      // defaultTypeColor; this list sets the order and color of the known ones (names matched after normalizing)
      types: PRODUCTION_TYPES, // الألوان والأيقونات فوق خالص (PRODUCTION_TYPES) - colors and icons at the top of this file
      defaultTypeColor: DEFAULT_TYPE_COLOR, // لون أي نوع جديد مش في القايمة (رمادي) - any new type not listed (gray)
      optionsCacheMinutes: 10, // كل قد ايه نقرا خيارات النوع من ERPNext - how often to re-read the options
    } as ConfigErpBatches,

    // الصدقات (الصفحة 3) - كل حاجة بتتحدث كل refreshSeconds
    // كل عملية = سجل "Charity Transaction" (مش مربوط بالحسابات): fund = الصندوق، txn_type = "صرف" أو "إيداع" أو "رصيد افتتاحي"،
    // amount = المبلغ، txn_date = التاريخ، beneficiary = صُرفت لـ، details = التفاصيل
    // الرصيد = (الرصيد الافتتاحي + الإيداع) − الصرف من أول ما بدأ، وصرف اليوم/الشهر بتوقيت القاهرة
    // "رصيد افتتاحي" بيدخل في الرصيد بس: مش صرف ولا إيداع، ومش بيتحسب في صرف اليوم/الشهر ولا "آخر صرف"
    // funds = الصناديق بالترتيب اللي بتظهر بيه في الشبكة (يمين فوق، شمال فوق، يمين تحت، شمال تحت)
    // الأسامي لازم تبقى زي اختيارات خانة fund في ERPNext بالظبط، ولو غيرت اسم هناك غيره هنا
    // عملية في صندوق مش في القايمة دي مش بتتعد (وبتتكتب في اللوج)
    // يوزر الداشبورد لازم يبقى ليه صلاحية Read على Charity Transaction، وإلا الصفحة تكتب "غير متصل"
    // لو ERPNext وقع بتفضل آخر بيانات نجحت مع "غير متصل"، ولو مفيش الصفحة كلها تكتب "غير متصل" (مش أصفار)
    // Charity (page 3): one "Charity Transaction" record per operation. funds = the 4 funds in grid order,
    // spelled exactly like the fund Select options. On failure the last good data stays with "غير متصل",
    // else the page shows "غير متصل" (never fake zeros)
    charity: {
      doctype: "Charity Transaction",
      // الأسامي بتظهر على الشاشة زي ما هي مكتوبة هنا بالظبط - names are shown exactly as written
      funds: ["خزينة حصة التعبئة", "خزينة حصة الانتاج", "خزينة خارجية 1", "خزينة خارجية 2"],
      // ===== صدقات الخزنة اللي بتتسجل لوحدها (Server Scripts في reports/erpnext-scripts/charity-auto.md) =====
      // مستند خزنة (Payment Entry / Journal Entry / سطر صدقات في Expense Claim) يبقى صدقة لو فيه سطر على
      // accounts.charityAccounts (5222 - صدقات) وفي نفس الوقت دخل أو خرج من treasuryAccounts.
      // الصندوق من كلام المستند (البيان / الملاحظات / المرجع / اسم الحساب) بعد توحيد العربي، بكلمات boxes تحت.
      // لو مفيش كلمة (أو أكتر من صندوق) مفيش حاجة بتتسجل، وبيظهر على الداشبورد "⚠ صدقة من غير صندوق".
      // ⚠️ لو غيرت الكلمات هنا لازم تولّد السكربتات تاني وتلزقها في ERPNext عشان يفضلوا زي بعض
      // Treasury charity recorded automatically (Server Scripts): a voucher is charity when it has a line on
      // accounts.charityAccounts AND moves money in/out of treasuryAccounts. The fund comes from the voucher text
      // (normalized Arabic) by these words; no word (or several funds) = nothing created, listed as "صدقة من غير صندوق"
      auto: {
        treasuryAccounts: ["1110 - الخزينة - AC"], // الخزنة - the treasury
        // حسابات الكاش: كل حساب نوعه كده في ERPNext + treasuryAccounts - cash accounts: every account of these types
        cashAccountTypes: ["Cash"] as string[],
        // من التاريخ ده بس بيتعرض "صدقة من غير صندوق" (يوم ما السكربتات اتلزقت) - only from this date
        since: "2026-11-17",
      },
      // ===== الصناديق وكلماتها - the boxes and their words =====
      // أي حركة فلوس على الخزنة أو أي حساب كاش (قيد يومية، سند صرف/قبض، مصروف موظف، سلفة، ...) كلامها
      // (البيان / الملاحظات / العنوان) فيه كلمة من keywords بتتسجل في الصندوق ده:
      // الكاش مدين (فلوس دخلت) = إيداع (وارد) في الصندوق، الكاش دائن (فلوس خرجت) = صرف (منصرف) من الصندوق.
      // charityKeywords = كلمات قصيرة بتتحسب بس لو المستند صدقة أصلا (سطر على حساب الصدقات أو نوع مصروف "صدقات")
      // عشان "انتاج" لوحدها في أي مستند تاني مش معناها صدقة.
      // المقارنة بعد التوحيد: من غير "ال"، أ/إ/آ = ا، ة = ه، ى = ي، من غير تشكيل، الأرقام العربي = إنجليزي،
      // والرقم لازق أو منفصل زي بعض ("الصدقات الخارجية 1" = "صدقات خارجيه1" = "خارجيه رقم ١" = "خ1").
      // الكلمة لازم تيجي كاملة: "خ 1" مش بتمسك في "بتاريخ 1". ضيف كلمات براحتك.
      // لو الكلام فيه صندوقين، أو "خارجية" من غير رقم (ومعاها صدقات / خزنة / صندوق) = "⚠ صدقة مش واضحة" (مش بنخمن)
      // Any cash movement whose text has one of a box's keywords goes to that box (cash debit = إيداع, credit = صرف).
      // charityKeywords only count when the line is already charity. Two boxes or "خارجية" with no number = unclear.
      boxes: [
        { fund: "خزينة حصة التعبئة", keywords: ["حصة التعبئة", "حصه التعبيه", "صدقات التعبئة", "صدقات التعبيه", "صدقه التعبئة"], charityKeywords: ["تعبئه", "تعبيه"] },
        { fund: "خزينة حصة الانتاج", keywords: ["حصة الانتاج", "صدقات الانتاج", "صدقه الانتاج"], charityKeywords: ["انتاج"] },
        { fund: "خزينة خارجية 1", keywords: ["خارجية 1", "خارجي 1", "خ 1", "خزنة 1 خارجي", "خزينة 1 خارجي", "خزنة 1 خارجية", "خزينة 1 خارجية"] },
        { fund: "خزينة خارجية 2", keywords: ["خارجية 2", "خارجي 2", "خ 2", "خزنة 2 خارجي", "خزينة 2 خارجي", "خزنة 2 خارجية", "خزينة 2 خارجية"] },
      ] as { fund: string; keywords: string[]; charityKeywords?: string[] }[],
      // "خارجية" من غير رقم = مش واضحة، بس لو الكلام فيه كلمة من unclearContext (عشان "الصرف الخارجية" مش صدقة)
      // "خارجية" with no number = unclear, only when the text also has an unclearContext word
      unclearWords: ["خارجية", "خارجي"] as string[],
      unclearContext: ["صدقات", "صدقة", "خزنة", "خزينة", "صندوق"] as string[],
      // من التاريخ ده بس مستندات الخزنة والكاش بتتحسب في الأرصدة لو الصندوق مفيهوش "رصيد افتتاحي"
      // (لو فيه، بتتحسب من تاريخ الرصيد الافتتاحي بتاعه: اللي قبله جواه). وبرضه من التاريخ ده "⚠ صدقة مش واضحة"
      // Vouchers count from a box's opening-balance date (earlier ones are inside it); this date if it has none
      vouchersSince: "2026-10-01",
      // ===== صدقات مصروفات الموظفين (Expense Claim) =====
      // كل سطر في جدول expenses نوعه من الأنواع دي في Expense Claim متسجل (docstatus = 1) = صرف صدقة:
      // التاريخ = expense_date، المبلغ = sanctioned_amount (أو amount)، التفاصيل = description، والصندوق من الـ description
      // بنفس كلمات boxes فوق. لو مفيش صندوق بيظهر في "⚠ صدقة من غير صندوق" (من auto.since)
      // سطور الأنواع التانية بتتحسب برضه لو كلامها فيه keywords صندوق (مش charityKeywords)
      // لو فيه Charity Transaction بنفس الصندوق والمبلغ والتاريخ ±1 يوم بيتحسب مرة واحدة (سجل الصدقات) و"⚠ متسجلة مرتين"
      // Expense Claim charity: each submitted "expenses" row of these types is one صرف (fund from its description).
      // No fund = listed under "صدقة من غير صندوق"; a matching Charity Transaction (fund, amount, date ±1) counts once
      expenseClaimTypes: ["صدقات"] as string[],
      // من التاريخ ده بس بيتحسب في الأرصدة: اللي قبله داخل في الرصيد الافتتاحي (1/10/2026)
      // Counted in the balances from this date only: anything earlier is inside the opening balance (1 Oct 2026)
      expenseClaimSince: "2026-10-01",
      // ===== حاجات مش صدقة للصناديق الأربعة (بتتشال من صفحة الصدقات خالص) =====
      // أي سجل صدقات / سطر مصروف موظف / مستند خزنة كلامه فيه كلمة من دول مش بيتحسب: لا في الصناديق ولا في الإجماليات
      // ولا في "⚠ صدقة من غير صندوق". المقارنة بعد توحيد العربي (ة = ه، أ/إ/آ = ا، ى = ي، من غير تشكيل ولا مسافات)
      // ومن غير "ال" في أول الكلمة، والكلمات القصيرة (3 حروف أو أقل زي "بيت") مش لازم تكون موجودة.
      // يعني "بيت الصوالحة" بتمسك: بيت الصوالحه / الصوالحة / صوالحه / لبيت صوالحة. ضيف كلمات تانية هنا براحتك
      // Not charity for the 4 funds (removed from the charity page completely): any Charity Transaction / Expense
      // Claim row / treasury voucher whose text has one of these is excluded from the funds, the totals and
      // "صدقة من غير صندوق". Matched after Arabic normalization, without a leading "ال"; short words (3 letters or
      // fewer, like "بيت") are optional. So "بيت الصوالحة" also catches الصوالحه / صوالحه / لبيت صوالحة
      excludeKeywords: ["بيت الصوالحة"],
    } as ConfigErpCharity,

    // أرصدة المخازن (الصفحة 2) - stock balances (page 2)
    // الرقم = مجموع actual_qty لكل الأصناف اللي في itemCodes (لو أكتر من صنف بيتجمعوا)
    // warehouses فاضية [] = كل مخازن الشركة، أو اكتب اسم المخزن بالظبط زي ERPNext مثلا ["مخزن منتج تام - تعبئة - AC"]
    // الأسماء (ربع كيلو، عادي، برتقال...) لازم تبقى زي اللي في data.stock تحت بالظبط، وأي اسم مش موجود هنا بيفضل يدوي
    // Names must match data.stock below exactly; anything not listed here stays manual
    // التفاصيل والأرصدة في docs/erp-mapping.md - details in docs/erp-mapping.md
    stock: {
      // المخازن دي حمولة عربيات ومش بتتحسب في رصيد المنتجات المعبأة (والكراتين بتاعتها)
      // عربية جديدة؟ ضيف اسم المخزن بتاعها هنا بالظبط زي ERPNext. وبرّه رصيد الشكاير الرئيسي كمان، والمواد الخام مش بيتأثروا
      // Vehicle-load warehouses, excluded from packaged products and from the sacks' MAIN stock; raw materials unaffected
      excludedWarehouses: [
        "مخزن سوزوكي 1 - AC",
        "مخزن سوزوكي 2 - AC",
        "مخزن سوزوكي 3 - AC",
        "مخزن سوزوكي 4 - AC",
        "مخزن الدبابة - AC",
        ...EXTRA_REPS.map((r) => r.warehouse),
      ] as string[],

      // مخازن القطاعي (الشكاير بس): نفس أصناف الشكاير بالظبط، بس متخزنة في مخزن القطاعي
      // رقم الشكارة الكبير والإجمالي = المخزن الرئيسي بس (من غير القطاعي ومن غير المخازن المستبعدة فوق)
      // والقطاعي مش بيظهر في صفحة المخازن خالص (لا كارت ولا لوحة تفاصيل ولا تنبيهات)
      // اكتب اسم المخزن بالظبط زي ERPNext (لاحظ "قطاعى" بالألف المقصورة). الحد الأدنى بيتقارن بالرئيسي بس
      // Retail warehouses (sacks only): same sack items, kept in the retail warehouse. The big sack numbers and the
      // total = MAIN only (no retail, no excludedWarehouses); retail isn't shown on the stock page at all (no card, details
      // panel or low-stock alert). Low stock compares MAIN only
      retailWarehouses: ["مخزن قطاعى - انتاج - AC"] as string[], // = مصدر «🏪 قطاعي» في أبلكيشن المصنع (sales.factory.retail) - also the factory app's retail source

      // المنتجات المعبأة: المنتج ← النوع - packaged: product -> variant
    // الأكواد هنا وفي prices = الأكواد الجديدة (= item_name في ERPNext). lib/item-identity.ts بيترجمها للي ERPNext شايله
    // سواء اتغيرت الأكواد هناك ولا لسه - codes here and in prices = the new codes (= the ERPNext item_name); translated
    // to whatever ERPNext holds, before or after the rename there
      packaged: {
        "ربع كيلو": {
          عادي: { source: "erp", itemCodes: ["باكت صغير"], warehouses: [PACKING_WAREHOUSE] },
          كامل: { source: "erp", itemCodes: ["باكت ربع"], warehouses: [PACKING_WAREHOUSE] }, // مفيش كرتونة ربع في ERPNext
        },
        "نص كيلو": {
          عادي: { source: "erp", itemCodes: ["باكت وسط"], warehouses: [PACKING_WAREHOUSE] },
          كامل: { source: "erp", itemCodes: ["باكت نص"], warehouses: [PACKING_WAREHOUSE] }, // مفيش كرتونة نص في ERPNext
        },
        كيلو: {
          عادي: { source: "erp", itemCodes: ["باكت كبير"], warehouses: [PACKING_WAREHOUSE] },
          كامل: { source: "erp", itemCodes: ["باكت 1 كيلو"], warehouses: [PACKING_WAREHOUSE] },
        },
        "2 كيلو": {
          عادي: { source: "erp", itemCodes: ["باكت جامبو"], warehouses: [PACKING_WAREHOUSE] },
          كامل: { source: "erp", itemCodes: ["باكت 2 كيلو"], warehouses: [PACKING_WAREHOUSE] },
        },
        "3 كيلو": {
          عادي: { source: "erp", itemCodes: ["كيس 3 كيلو جازوارينا"], warehouses: [PACKING_WAREHOUSE] }, // مفيش كرتونة 3 كيلو
        },
        "فحم مضغوط": {
          كرتونة: { source: "erp", itemCodes: ["كارتونة فحم مضغوط"], warehouses: [PACKING_WAREHOUSE] },
        },
      } as Record<string, ConfigErpStockMap>,

      // الشكاير: الشكارة ← النوع - sacks: sack -> variant
      // warehouses فاضية = كل المخازن ما عدا retailWarehouses وexcludedWarehouses (القطاعي بيتحسب لوحده)
      // empty warehouses = every warehouse except retailWarehouses and excludedWarehouses (retail is counted separately)
      sacks: {
        "شكاير برتقال": {
          ناعم: { source: "erp", itemCodes: ["شيكارة فحم برتقال ناعم"], warehouses: [] },
          خشن: { source: "erp", itemCodes: ["شيكارة فحم برتقال خشن"], warehouses: [] },
          مكمورة: { source: "erp", itemCodes: ["فحم برتقال مكمورة", "فحم برتقال مكمورة مصنع"], warehouses: [] },
        },
        "شكاير مانجو": {
          ناعم: { source: "erp", itemCodes: ["شيكارة فحم مانجة ناعم"], warehouses: [] },
          خشن: { source: "erp", itemCodes: ["شيكارة فحم مانجة خشن"], warehouses: [] },
        },
        "شكاير جازوارينا": {
          ناعم: { source: "erp", itemCodes: ["شيكارة فحم جازوارينا ناعم"], warehouses: [] },
          خشن: { source: "erp", itemCodes: ["شيكارة فحم جازوارينا خشن"], warehouses: [] },
          مكمورة: { source: "erp", itemCodes: ["فحم جازوارينا مكمورة", "فحم جازوارينا مكمورة مصنع"], warehouses: [] },
        },
      } as Record<string, ConfigErpStockMap>,

      // الأخشاب: باسم النوع أو النوع الفرعي (جازوارينا/توت/زيتون جوه بلدي) - wood: by type or sub-type name
      // الوحدة اللي بتظهر = وحدة أول صنف خشب في ERPNext - the unit shown is the first wood item's ERPNext unit
      wood: {
        برتقال: { source: "erp", itemCodes: ["خشب برتقال"], warehouses: [] },
        مانجو: { source: "erp", itemCodes: ["خشب مانجة"], warehouses: [] },
        جوافة: { source: "erp", itemCodes: ["خشب جوافة"], warehouses: [] },
        جازوارينا: { source: "erp", itemCodes: ["خشب جازوارينا"], warehouses: [] },
        توت: { source: "erp", itemCodes: ["خشب توت"], warehouses: [] },
        زيتون: { source: "erp", itemCodes: ["خشب زايتون"], warehouses: [] },
        "بيت نار": { source: "erp", itemCodes: ["خشب بيت نار"], warehouses: [] },
      } as ConfigErpStockMap,

      // مواد التعبئة: الوحدة اللي بتظهر = وحدة الصنف في ERPNext - packaging: the unit shown is the ERPNext unit
      packaging: {
        "أكياس تعبئة": { source: "erp", itemCodes: ["اكياس تعبئة 60*70", "اكياس تعبئة 40*50"], warehouses: [] },
        "رولات ربع": { source: "erp", itemCodes: ["رول احمر"], warehouses: [] },
        "رولات نص": { source: "erp", itemCodes: ["رول ازرق"], warehouses: [] },
        "أكياس كيلو": { source: "erp", itemCodes: ["بوكس كيلو"], warehouses: [] },
        "أكياس 2 كيلو": { source: "erp", itemCodes: ["بوكس 2 كيلو"], warehouses: [] },
        "أكياس 3 كيلو": { source: "erp", itemCodes: ["بوكس 3 كيلو"], warehouses: [] },
        // بكر اللاصق: صنف "بكر لاصق" في ERPNext، الرصيد من كل المخازن والوحدة "عدد" من ERPNext
        "بكر لاصق": { source: "erp", itemCodes: ["بكر لاصق"], warehouses: [] },
      } as ConfigErpStockMap,
    },
  },

  // ============================================================
  // الإنتاج والأفران - صفحة الإنتاج وكارت "إنتاج النهارده" في الرئيسية (البيانات من erp.batches و erp.kilns)
  // Production - the production page and the main page "إنتاج النهارده" card (data from erp.batches and erp.kilns)
  // ============================================================

  production: {
    refreshSeconds: 30, // الشاشة بتسأل كل 30 ثانية (وصفحة الإنتاج ظاهرة بس) - every 30 s, only while the production page is shown
    cacheSeconds: 60, // السيرفر والـ CDN بيكلموا ERPNext مرة كل 60 ثانية بالكتير - ERPNext is asked at most once per 60 s
    // ===== "طرحات النهارده": كل الطرحات ظاهرة دايما (من غير "+N")، والشكل بيتغير مع العدد =====
    // لحد fullMax: كارت كبير لكل طرحة في سطر · لحد gridMax: عمودين كروت أصغر · أكتر: سطر لكل طرحة والأحدث أكبر فوق.
    // لو الكارت هيبقى أقصر من fullMinHeight / gridMinHeight بينزل للشكل اللي بعده عشان الكلام ميتقطعش
    // "Today's batches": every batch is always shown (no "+N"); the layout changes with the count: up to fullMax a big
    // card per row, up to gridMax two columns of smaller cards, more = one line each with the newest bigger on top.
    // A card shorter than fullMinHeight / gridMinHeight steps down to the next layout so nothing is cut
    batchLayout: {
      fullMax: 4,
      gridMax: 8,
      fullMinHeight: 160, // أقل ارتفاع لكارت كبير (أقل = عمودين) - the smallest big card (less = two columns)
      gridMinHeight: 120, // أقل ارتفاع لكارت في العمودين - the smallest card in the two columns
      lineMinHeight: 26, // سطر أقصر من كده = السطور بتتقسم على عمودين - a line shorter than this = lines in two columns
      lineMax: 54, // أطول سطر - the tallest line
      topLineMax: 84, // سطر الطرحة الأحدث (أكبر) - the newest batch line (bigger)
      lineFontMin: 11,
      lineFontMax: 20,
    },
    // رسم الإنتاج بالساعة النهارده: من الساعة دي لحد الساعة دي (طرحة قبل/بعد كده بتدخل في أول/آخر عمود)
    // Today's hourly chart: from this hour to this hour (exits outside go into the first / last bar)
    hourFrom: 6,
    hourTo: 22,
    // ===== الطرحة = 2 أو 3 ترولات من نفس الفرن (كل وزنة = ترول واحد) =====
    // السجلات القديمة من غير batch_id بتتجمع كده: نفس الفرن (ونفس الغرفة لو مكتوبة) وكل ترول خارج في حدود
    // batchWindowMinutes دقيقة من الترول اللي قبله = نفس الطرحة، وبحد أقصى maxTrolleysPerBatch ترول في الطرحة.
    // وفي شاشة الأوبريتر: الطرحة بتفضل "مفتوحة" (الوزنة الجاية بتروحلها) لحد ما تكمل أو يعدي الوقت ده من آخر ترول
    // A batch = 2 or 3 trolleys from one kiln (each weighing = one trolley). Older records without batch_id group by:
    // same kiln (+ same room when set), each trolley within batchWindowMinutes of the previous one, at most
    // maxTrolleysPerBatch trolleys. On the operator screen a batch stays open until full or this long after its last trolley
    batchWindowMinutes: 15, // دقايق بين ترول والتاني في نفس الطرحة - minutes between trolleys of one batch
    // ترتيب الطرحة في اليوم (بالوقت): "الطرحة الأولى"، "الطرحة التانية"... وبعد آخر كلمة "الطرحة 11"، "الطرحة 12"
    // A batch's order in its day (by time); past the end of this list "الطرحة 11", "الطرحة 12"...
    // ألوان وأيقونات الأنواع (كروت الطرحات، آخر وزنة، التفاصيل، ملخص الشهر، شاشة الأوبريتر، التنبيه) - من PRODUCTION_TYPES فوق
    // Type colors and icons (batch cards, last weighing, details, month summary, operator app, alert) - PRODUCTION_TYPES above
    types: PRODUCTION_TYPES,
    defaultTypeColor: DEFAULT_TYPE_COLOR,
    batchOrdinals: ["الأولى", "التانية", "التالتة", "الرابعة", "الخامسة", "السادسة", "السابعة", "التامنة", "التاسعة", "العاشرة"],
    maxTrolleysPerBatch: 3, // أكبر عدد ترولات في الطرحة (الأوبريتر بيختار من 2 لحد كده) - most trolleys per batch (operator picks 2..this)
    // مشهد الميزان في "آخر وزنة": اللفة كلها (الترول ينزل، العد، الرمش، ثانيتين واقف، يطلع) بالثواني
    // The "آخر وزنة" scale scene: one full loop (drop, count, blink, 2 s hold, lift off) in seconds
    scaleLoopSeconds: 6.5,
    glowSeconds: 6, // كارت "آخر وزنة" بينور كام ثانية لما طرحة جديدة تخرج - how long "آخر وزنة" glows on a new exit
    // جوه المصنع: أحداث "kiln_exit" على طول من الإيجنت ({it.agentBaseUrl}/status.json كل liveSeconds، مهلة liveTimeoutMs)
    // فالطرحة الجديدة بتظهر في "آخر وزنة" و"طرحات النهارده" على طول. برا المصنع = التحديث العادي (refreshSeconds)
    // liveWsPath: لو الإيجنت عنده WebSocket (مثلا "/ws") المتصفح بيشترك فيه، ولو وقع بيرجع لـ status.json. null = status.json بس
    // Inside the factory: "kiln_exit" events straight from the agent ({it.agentBaseUrl}/status.json every liveSeconds,
    // timeout liveTimeoutMs), so a new exit shows in "آخر وزنة" and "طرحات النهارده" at once. Outside = the normal refresh.
    // liveWsPath: when the agent has a WebSocket (e.g. "/ws") the browser subscribes to it, falling back to status.json
    // when it drops. null = status.json only
    liveSeconds: 5,
    liveTimeoutMs: 2000,
    liveWsPath: null as string | null,
    // ===== تنبيه طرحة جديدة (على كل الصفحات) =====
    // كل ترول جديد (من الإيجنت على الشبكة، أو التحديث العادي برا المصنع) والكارت بيوري تقدم الطرحة بتاعته: صوت قصير (public/sounds/kiln-exit.wav)،
    // والشاشة بتروح لصفحة "الإنتاج والأفران" وتقف عليها alertHoldSeconds مع كارت كبير للطرحة، وبعدين التقليب بيكمل
    // (ولو كانت صفحة تانية متثبتة بترجعلها). كذا طرحة مع بعض = ورا بعض alertQueueSeconds لكل واحدة وصوت لكل طرحة.
    // مش بيشتغل أول ما الصفحة تفتح (الطرحات اللي بعد كده بس)، ولو لوحة تفاصيل مفتوحة بيستنى لحد ما تتقفل
    // New kiln exit alert (all pages): a chime, jump to the production page and hold it alertHoldSeconds with a big
    // card, then rotation resumes (or returns to the pinned page). Several at once = one after another,
    // alertQueueSeconds each, one chime per exit. Never on first load; waits while a details panel is open
    alertEnabled: true,
    alertVolume: 0.8, // 0 - 1
    alertHoldSeconds: 30,
    alertQueueSeconds: 5,
    alertSound: "/sounds/kiln-exit.wav",
    // مقاسات الكارت بالبكسل (ثابتة) - the card's sizes in px (fixed)
    // batchFontSize = سطر تقدم الطرحة "طرحة فرن 3 — ترول 2 من 3" وشرايح الترولات - the batch progress line and trolley chips
    alertCard: { width: 860, titleFontSize: 54, weightFontSize: 110, unitFontSize: 34, chipFontSize: 30, labelFontSize: 18, batchFontSize: 26 },
  },

  // ============================================================
  // اللي بيحصل دلوقتي - كارت الأحداث في الرئيسية (العمود اللي على الشمال)
  // The live activity feed - the main page card (left column)
  // كل 30 ثانية الشاشة بتسأل عن الجديد، وأي حاجة اتعملت بعد ما الصفحة فتحت بتظهر في الصندوق الكبير اللي فوق
  // وبتنبض pulseCount مرة، وبعدين بتنزل للقايمة. لو جم كذا حدث مع بعض بيستنوا دورهم واحد ورا التاني
  // Every 30 s the screen asks for anything new; each event created after the page opened shows in the big box
  // on top, pulses pulseCount times, then slides into the list. Several at once wait their turn, one after another
  // ============================================================

  // ============================================================
  // حسابات فلاتر "سلف" و"صدقات" في لوحة تفاصيل الخزنة والمحافظ
  // Accounts behind the "سلف" and "صدقات" filters in the treasury / wallet details panel
  // ============================================================
  accounts: {
    // حساب سلف الموظفين (القروض والسلف للموظفين). قروض البنوك (24xx) مش هنا لأنها قروض على الشركة
    // The employee advances / loans account. Bank loans (24xx) are not here: they are the company's own loans
    advanceAccounts: ["1620 - سلف الموظفيين - AC"] as string[],
    // حساب الصدقات: أي قيد على الخزنة / المحفظة في نفس المستند بتاعه سطر على الحساب ده يتحسب صدقة
    // The charity account: a cash entry whose voucher also has a line on this account counts as charity
    charityAccounts: ["5222 - صدقات - AC"] as string[],
  },

  activity: {
    refreshSeconds: 30, // الشاشة بتسأل كل 30 ثانية (والرئيسية ظاهرة بس) - every 30 s, only while the main page is shown
    cacheSeconds: 30, // السيرفر والـ CDN بيكلموا ERPNext مرة كل 30 ثانية بالكتير - ERPNext is asked at most once per 30 s
    // أنواع الأحداث اللي بتظهر (امسح أي نوع مش عايزه):
    // money = وارد ومنصرف الخزنة وكل المحافظ، kiln = طرحة خرجت، sales = فواتير البيع والمرتجعات،
    // stock = أذون المخزن (صرف / إضافة / تحويل / تصنيع)، charity = الصدقات، salary = تسويات المرتبات (النوع والاسم بس، من غير مبلغ)
    // Event types shown (remove any you don't want): money = treasury and wallet moves, kiln = kiln exits,
    // sales = sales invoices and returns, stock = stock entries, charity = charity, salary = salary adjustments (no amounts)
    // it = جهاز أو راوتر فصل / رجع (من إيجنت IT، البيانات الحقيقية بس، عمرها ما بتبقى تجريبية) - it = device down / up (real agent data only)
    enabledTypes: ["money", "kiln", "sales", "stock", "charity", "salary", "it", "kiln_status"] as ("money" | "kiln" | "sales" | "stock" | "charity" | "salary" | "it" | "kiln_status")[],
    pulseCount: 5, // الحدث الجديد بينبض كام مرة قبل ما ينزل للقايمة - how many times a new event pulses before it moves down
    pulseSeconds: 1, // مدة النبضة الواحدة بالثواني - one pulse, in seconds
    listSize: 8, // عدد الأحداث في القايمة تحت الصندوق (الأحدث فوق) - events kept in the list under the box (newest on top)
    stripSize: 60, // في شريط «سجل العمليات» (بـ scroll لوحده) - in the operations log's strip (its own scroll)
  },

  // ============================================================
  // الصفحات - الداشبورد بقى كذا صفحة، والتنقل بالأسهم اللي فوق على الشمال أو أسهم الكيبورد
  // Pages - the dashboard has several pages (arrows at the top-left of the header or keyboard arrows)
  // ============================================================

  // ============================================================
  // إيجنت IT على جهاز IT في المصنع (من غير صفحة دلوقتي - الصفحة 7 بقت "واتساب")
  // الإيجنت بيبعت POST /api/it/status (الشكل في docs/it-agent-payload.md) بالهيدر x-it-secret = IT_AGENT_SECRET،
  // وأحداثه بتظهر في "اللي بيحصل دلوقتي". نفس السر بيستخدمه للميزان والواتساب
  // The IT agent on the factory IT PC (no page of its own now - page 7 is "واتساب"). It POSTs /api/it/status (schema in
  // docs/it-agent-payload.md) with x-it-secret = IT_AGENT_SECRET; its events reach the activity feed. The same secret
  // is used for the scale and WhatsApp endpoints
  // ============================================================
  it: {
    // الإيجنت بيبعت مرة كل دقيقتين بالكتير (السيرفر بيرفض أسرع من كده بـ 429) - the agent posts at most once per 2 minutes
    agentMinPostSeconds: 120,
    agentOfflineSeconds: 300, // مفيش تحديث من الإيجنت المدة دي = "الإيجنت مش متصل" - no update for this long = agent offline
    // عنوان الإيجنت على شبكة المصنع: المتصفح بيسأل {agentBaseUrl}/status.json على طول عشان الطرحات توصل في ساعتها
    // (جوه المصنع بس، HTTPS بشهادة elsafwa-ca متسطبة). مفيش باسورد في الرابط ده أبدا
    // The agent on the factory LAN: the browser asks {agentBaseUrl}/status.json directly so kiln exits show at once
    // (inside the factory only, HTTPS with the elsafwa-ca cert installed). Never a password in this URL
    agentBaseUrl: "https://192.168.1.200:8443",
    // شاشة الأوبريتر (زرار "📱 شاشة الأوبريتر" في صفحة الإنتاج بيفتح QR ليها) - the operator screen (QR from the production page)
    operatorUrl: "https://elsafwadashboard.vercel.app/operator",
  },
  // 🆕 عميل جديد من تطبيق المناديب: لازم لوكيشن GPS + تأكيد الأدمن، وعمولة على أول فاتورة بيع ليه (تقرير بس، من غير قيود).
  // users = بيشوفوا الجرس والصفحة والتقرير؛ التأكيد / الرفض للأدمن (users.admin) بس
  // New customers from the reps' app: a GPS location + the admin's approval are required, and a commission on his first sale
  // invoice (a report only, no entries). users = who sees the bell, the page and the report; only the admin decides
  newCustomers: {
    users: ["ziyad", "hamada", "ashraf"] as string[],
    commissionFrom: "2027-01-01", // اللي اتسجل قبل كده مش «عميل جديد» للعمولة - created earlier = no commission
    perPacket: 20, // ج.م للباكت في أول فاتورة (المرتجع مخصوم) - EGP per packet of the first invoice (returns deducted)
    maxAccuracyM: 100, // دقة أسوأ من كده = مرفوض - a worse accuracy is refused
    nearMeters: 30, // عميل متسجل أقرب من كده = تحذير - a registered customer closer than this = a warning
    maxAgeMinutes: 30, // اللوكيشن بيتاخد وقت التسجيل - the point must be recent
  },

  // ============================================================
  // واتساب (الصفحة 7) - جروبات الواتساب قراية بس (مفيش إرسال خالص)
  // كمبيوتر الـ IT بيبعت الرسايل لـ POST /api/wa/ingest والملفات لـ POST /api/wa/upload بالهيدر x-it-secret
  // (الشكل في docs/whatsapp-agent.md). الرسايل في Neon Postgres (DATABASE_URL) والملفات في Vercel Blob (private)
  // WhatsApp (page 7) - read-only WhatsApp groups (no sending at all). The IT PC posts messages to /api/wa/ingest and
  // files to /api/wa/upload with x-it-secret (schema in docs/whatsapp-agent.md). Messages in Neon Postgres
  // (DATABASE_URL), files in Vercel Blob (private)
  // ============================================================
  // ===== 📑 التقارير الجاهزة (تاب في إدارة المصنع): 5 تقارير يومية بشكل شيتات الإكسيل =====
  // users = اللي بيشوفوها وينزلوها (والـ API كمان)، وغيرهم بصلاحية لكل قسم من المستخدمين والصلاحيات. التعديل / الإخفاء للأدمن (users.admin) بس. كل يوم بيتحفظ منه أرقام بس في Neon
  // Ready reports (a tab on the control page): 5 daily reports in the Excel sheets' look. users = the only ones who see and
  // download them (the API too). Overrides / hiding: users.admin only. Each day keeps numbers only in Neon
  readyReports: {
    users: ["ziyad", "hamada", "ashraf"] as string[],
    // ✏️ اللي بيكتبوا بيانات الـ HR اليومية (إضافي / يومية / إجازات / الأسامي) - who types the daily HR data
    hrEditors: ["ziyad", "enas"] as string[],
    // 📁 الملفات القانونية للموظفين: الأدمن ودول بس - the employees' legal files: the admins and these only
    hrFiles: ["enas"] as string[],
    hrMinStayMinutes: 30, // آخر بصمة أقرب من كده لأول بصمة = بصمة مكررة مش انصراف - a last punch closer than this to the first is a repeat, not a departure
    startDay: "2026-12-26", // أول يوم في الأرشيف - the archive's first day
    // جملة = فاتورة فيها كام باكت على الأقل (أقل من كده = قطاعي) - wholesale = an invoice with at least this many packets
    wholesaleMinPackets: 10,
    sackStock: "3 كيلو", // «الأكياس» في التقارير = صنف الـ 3 كيلو، برّه عدد الباكت - the reports' "bags", outside the packet count
    pressedStock: "فحم مضغوط",
    // الموزعين بترتيب التقارير. customers = أسامي العميل في ERPNext، branches = وكمان فروعه («الاسم - …»)، always = عموده ثابت في تفاصيل المبيعات
    // The distributors in report order. customers = his ERPNext customer ids, branches = his branches too ("name - …"), always = a fixed column in the details report
    distributors: [
      { key: "amr", name: "عمرو خاطر", customers: ["عمرو خاطر"], always: true },
      { key: "adel", name: "محمد عادل حمزة", customers: ["محمد عادل حمزة"], branches: true, always: true },
      { key: "osama", name: "أسامة شبرا", customers: ["اسامه شبرا"], always: true },
      { key: "ahmed", name: "احمد حسان", customers: ["احمد حسان"], always: true },
      { key: "azbawy", name: "حمادة العزباوي", customers: ["حماده العزباوي", "حماده العزباوي تعبئة"], always: false },
    ] as { key: string; name: string; customers: string[]; branches?: boolean; always: boolean }[],
    detailsOrder: ["amr", "ahmed", "osama", "adel", "azbawy"], // ترتيب أعمدة الموزعين في تفاصيل المبيعات - the distributor columns' order in the details report
    dayRows: 7, // أكتر عدد صفوف في يومي الموزعين (اللي زيادة بيتجمع في «المصنع») - most rows in the distributors' daily report
  },

  whatsapp: {
    // الرسايل بتتمسح لوحدها بعد text يوم، والصور والملفات والفويسات بعد media يوم
    // Messages are deleted automatically after `text` days; images, files and voice notes after `media` days
    retentionDays: { text: 90, media: 30 },
    gridRefreshSeconds: 30, // صفحة الجروبات بتسأل كل 30 ثانية (والصفحة ظاهرة بس) - the groups grid, only while visible
    chatRefreshSeconds: 10, // جوه الشات كل 10 ثواني (والشات مفتوح وظاهر بس) - inside a chat, only while open and visible
    // 🐘 النبضة الفاضية بتتكتب في Neon مرة كل 50 دقيقة بالكتير (عشان Neon ينام) — الرسايل الجديدة بتحدّثها على طول
    // The empty heartbeat reaches Neon at most every 50 min (so Neon can sleep) — new messages update it at once
    staleSyncMinutes: 60, // مفيش مزامنة من كمبيوتر الـ IT المدة دي = تحذير - no sync for this long = a warning
    pageSize: 50, // كام رسالة في كل مرة (والأقدم بتتحمل وانت طالع لفوق) - messages per page (older ones load scrolling up)
    searchLimit: 100, // أكتر عدد نتايج للبحث - most search results
    maxUploadMB: 4, // أكبر ملف (حد Vercel 4.5 ميجا للطلب) - the largest file (Vercel allows 4.5 MB per request)
    // جروبات متثبتة فوق في عمود كل قسم (المفتاح = id القسم)، بالترتيب ده بالظبط ودايما فوق. الجروب بيتكتب بالـ id أو
    // بالاسم (بالظبط أو بعد التوحيد زي الكلمات). المتثبت بيلمع عادي لما تجيله رسالة بس مش بيتحرك من مكانه، والباقي
    // تحته بآخر رسالة. قسم مش مكتوب هنا = كله بآخر رسالة
    // Groups pinned at the top of each section column (key = section id), always on top in exactly this order. A group
    // is written by id or name (exact or normalized like the keywords). A pinned group still flashes on a new message
    // but never moves; the rest follow by last message. A section not listed = all by last message
    pinned: {
      reps: ["مبيعات التعبئة"],
      treasury: ["بنوك مصنع الصفوة", "مصروفات مصنع الصفوة"],
    } as Record<string, string[]>,
    hidden: [] as string[], // جروبات متتعرضش خالص (id أو الاسم) - groups never shown (id or name)
    // ===== الإرسال من الشات (نص بس، والرد على رسالة اختياري) =====
    // الكتابة مقفولة لحد ما حد يكتب الباسورد: بيتفحص على السيرفر قصاد WA_SEND_PASSWORD (في Vercel بس، عمره ما يتكتب هنا)،
    // ولو صح كوكي httpOnly بيفتح الإرسال unlockMinutes دقيقة. passwordTries غلط = قفل passwordLockMinutes دقيقة.
    // الرسالة بتتحط في طابور (wa_outbox) وكمبيوتر الـ IT بيسأل GET /api/wa/outbox كل 5 ثواني ويبعتها
    // (docs/whatsapp-agent.md). رسالة فضلت مستنية أكتر من outboxMaxAgeMinutes بتتلغي (عشان متتبعتش متأخر)
    // Sending from the chat (text only, optional reply-to). Locked until the password is entered: checked on the server
    // against WA_SEND_PASSWORD (Vercel only, never written here); on success an httpOnly cookie unlocks sending for
    // unlockMinutes. passwordTries wrong = locked for passwordLockMinutes. The message goes to an outbox (wa_outbox) that
    // the IT PC polls every 5 s (docs/whatsapp-agent.md). A message still pending after outboxMaxAgeMinutes is cancelled
    sendLimits: {
      minSecondsBetween: 10, // رسالة واحدة كل 10 ثواني بالكتير - at most one message every 10 seconds
      perHour: 30, // 30 رسالة في الساعة بالكتير - at most 30 per hour
      maxChars: 4000, // أطول رسالة - the longest message
    },
    sendLabel: "لوحة الإدارة", // اسم الراسل في الطابور والسجل - the sender label in the outbox and the log
    unlockMinutes: 30,
    passwordTries: 5,
    passwordLockMinutes: 15,
    outboxMaxAgeMinutes: 30,
    // 📲 فاتورة المصنع ← جروبها أول ما تتحفظ. الأسامي دي البداية بس: الأدمن بيغيّر الجروب من إدارة المصنع ← الإعدادات. keepHours =
    // كمبيوتر الـ IT مقفول؟ الفاتورة بتستناه المدة دي وبعدها ❌ + «ابعت تاني»
    // A factory invoice → its group the moment it is saved. These names are only the start: the admin changes the group in the settings tab.
    // keepHours = how long an invoice waits for an offline IT PC before it turns into a failure with "send again"
    factoryInvoices: { groups: { retail: "مبيعات مخزن القطاعى", packets: "مصنع التعبئه", sacks: "مبيعات مصنع الإنتاج" }, keepHours: 48 },
    // لون كل جروب: بالاسم أو الـ id، والباقي بالترتيب من colors - a color per group by name or id; others cycle colors
    groupColors: {} as Record<string, string>,
    colors: ["#22C55E", "#3B82F6", "#F97316", "#A855F7", "#EC4899", "#14B8A6", "#EAB308", "#EF4444", "#06B6D4", "#84CC16"],
    // ===== تقسيم الجروبات لأقسام (كل قسم بعنوانه ولونه وعدد جروباته، وجواه نفس الترتيب: الصورة الأول وبعدين رسالة/يوم)
    // الترتيب في الفحص: sectionOverrides الأول، وبعدين الأقسام بالترتيب ده (أول قسم كلمة من كلماته في اسم الجروب = هو)،
    // واللي ملوش قسم بيروح للقسم اللي default: true. الكلمات بتتقارن بعد التوحيد: من غير مسافات ولا تشكيل، ة = ه،
    // أ / إ / آ = ا، ى = ي، ئ = ي، ؤ = و، والإنجليزي small. يعني "تعبئة" = "تعبيه" = "التعبئه"
    // Group sections (each with its title, color and count; inside, the same sort: picture first, then messages/day).
    // Check order: sectionOverrides first, then the sections in this order (the first whose keyword is in the group
    // name wins); the rest go to the default: true section. Keywords match after normalizing: no spaces or diacritics,
    // ة = ه, أ / إ / آ = ا, ى = ي, ئ = ي, ؤ = و, English lower-case
    // ===== الأعمدة: كل قسم عمود لوحده جنب بعض (من اليمين للشمال بالترتيب ده) - one column per section (right to left) =====
    // 4 أعمدة: التعبئة والبلاستيك | المناديب | الإنتاج | الخزنة والحضور - 4 columns (right to left)
    columnOrder: ["packaging", "reps", "production", "treasury"],
    // ===== تنبيه "رسالة جديدة" (على كل الصفحات): spotlight =====
    // الشاشة بتسأل كل latestPollSeconds سؤال صغير بس (آخر رسالة جت امتى، من Redis)، ولو فيه جديد بتجيب الرسايل نفسها.
    // رسالة جديدة: صوت هادي واحد بس لكل كارت (عمره ما بيتكرر لنفس الرسايل)، والشاشة بتروح لصفحة الواتساب وبيظهر كارت كبير
    // في النص (صورة الجروب واسمه وقسمه، الراسل، الساعة، والرسايل نفسها: نص كامل، صور، ملفات، فويس). رسايل نفس الراسل في نفس
    // الجروب خلال spotlightGroupMinutes = كارت واحد، والباقي طابور ورا بعض. كل كارت spotlightSeconds (+spotlightExtraSeconds
    // لو فيه صور أو نص أطول من spotlightLongText حرف)، وبعد آخر كارت الجروب بيلمع مرتين spotlightFlashSeconds والشاشة بترجع
    // للصفحة اللي كانت عليها. تنبيه الطرحة ليه الأولوية. مفيش تنبيه أول ما الصفحة تفتح، ولا ولوحة تفاصيل أو شات مفتوح.
    // رسايل أقدم من alertMaxAgeMinutes (زي التاريخ القديم المستورد) مش بتعمل تنبيه
    // "New message" alert (every page): a spotlight. A tiny check every latestPollSeconds (from Redis); when something is
    // new the messages themselves are fetched. ONE soft chime per card (never repeated for the same messages), jump to the
    // WhatsApp page and a big centered card (group picture, name, section, sender, time and the content: full text,
    // images, files, voice notes). The same sender in the same group within spotlightGroupMinutes = one card; others queue.
    // Each card spotlightSeconds (+spotlightExtraSeconds with images or text longer than spotlightLongText); after the
    // last one the group flashes spotlightFlashSeconds and the screen returns to its page. Kiln alerts win. Never on page
    // load, or while a details panel / chat is open. Messages older than alertMaxAgeMinutes never alert
    latestPollSeconds: 15,
    alertEnabled: true,
    alertSound: true, // false = من غير صوت - no chime
    spotlightSeconds: 6,
    spotlightExtraSeconds: 2,
    spotlightLongText: 220,
    spotlightGroupMinutes: 2,
    spotlightFlashSeconds: 2,
    alertMaxAgeMinutes: 60,
    // ساعات الهدوء بتوقيت القاهرة: لا صوت ولا نقل للصفحة (الرسايل بتتحفظ عادي). null = من غير ساعات هدوء
    // Quiet hours (Cairo time): no chime, no jump (messages are still saved). null = no quiet hours
    quietHours: { from: "22:00", to: "07:00" } as { from: string; to: string } | null,
    // prefixes = الاسم بيبدأ بيها (زي 🟢)، salesReps = الاسم فيه "جروب" + اسم مندوب من sales.reps
    // prefixes = the name starts with one (like 🟢); salesReps = the name has "جروب" + a rep name from sales.reps
    sections: [
      {
        id: "reps",
        title: "المناديب",
        icon: "🚚",
        color: "#22C55E", // أخضر - green
        keywords: [] as string[],
        prefixes: ["🟢"],
        salesReps: true,
      },
      {
        id: "packaging",
        title: "التعبئة والبلاستيك",
        icon: "📦",
        color: "#3B82F6", // أزرق - blue
        keywords: ["تعبئ", "تعبي", "القادسية", "باك فور", "باكفور", "back for", "backfor", "بلاستيك"],
      },
      {
        id: "treasury",
        title: "الخزنة والحضور",
        icon: "💰",
        color: "#EAB308", // دهبي - gold
        // الخزنة (بنوك، مصروفات) + جروبين الحضور - the treasury (banks, expenses) + the 2 attendance groups
        keywords: ["بنوك", "مصروفات", "حضور وانصراف", "حضور وغياب"],
      },
      {
        id: "production",
        title: "الإنتاج",
        icon: "🔥",
        color: "#F97316", // برتقالي - orange
        keywords: [] as string[],
        default: true, // أي جروب ملوش قسم بييجي هنا - any group without a section lands here
      },
    ] as {
      id: string;
      title: string;
      icon: string;
      color: string;
      keywords: string[];
      prefixes?: string[];
      salesReps?: boolean;
      default?: boolean;
    }[],
    // نقل جروب بالإيد لقسم: "id الجروب أو اسمه بالظبط": "id القسم" (reps / packaging / treasury / production)
    // Move a group by hand: "group id or exact name": "section id"
    // مثال - example: { "120363040866284130@g.us": "treasury", "المشتريات": "packaging" }
    sectionOverrides: {
      "مجموعة المقترحات": "treasury", // المقترحات: من الإنتاج للخزنة والحضور - suggestions: moved from production to treasury
      "علاء ابراهيم وصفي": "reps", // من غير "جروب" في الاسم: لو الـ 🟢 اتشالت يفضل في المناديب - no "جروب": stays a rep group without the 🟢
      "مبيعات التعبئة": "reps", // مبيعات التعبئة: من التعبئة للمناديب (متثبت أول واحد) - sales: packaging -> reps (pinned first)
    } as Record<string, string>,
  },

  // ============================================================
  // الموردين (الصفحة 7) - موردين الخشب والبلاستيك، قراية بس من ERPNext
  // - الرصيد = رصيد المورد على حساب الموردين (payableAccounts) من GL: دائن − مدين من الأول، من غير الملغي.
  //   موجب = "ليه عندنا" (علينا فلوس ليه)، سالب = "لينا عنده" (دفعنا مقدم)
  // - التوريد = فواتير المشتريات المعتمدة (فيها المخزون، update_stock)، والدفعات = قيود مدين على نفس الحساب
  // - البيانات بتتجاب بس والصفحة / اللوحة ظاهرة، وكاش cacheSeconds على السيرفر
  // Suppliers (page 7) - wood and plastic suppliers, read-only from ERPNext. Balance = the supplier's balance on the
  // payable account(s) from GL: credit − debit, all time, not cancelled. Positive = we owe them; negative = advance
  // paid. Supplies = submitted Purchase Invoices (they carry the stock); payments = debits on the same account
  // ============================================================
  suppliers: {
    cacheSeconds: 60,
    // لو السيرفر مردش في المدة دي: رسالة خطأ وزرار "حاول تاني" بدل "جاري التحميل" - no answer in this long: an error with a retry button, not an endless loader
    loadTimeoutSeconds: 25,
    company: "ALSafwa Coal",
    // حساب الموردين (الأرصدة من هنا بس). "2140 - دائنون أخرون" مش هنا - the payable account (balances only from here)
    payableAccounts: ["2110 - الموردين - AC"] as string[],
    // مورد رصيده صفر ومورّدش حاجة آخر activeDays يوم بيستخبى - a zero-balance supplier with no supply in this many days is hidden
    activeDays: 90,
    // مورد رصيده أقل من كده في أي اتجاه (ليه أو علينا) = خالص: مش بيظهر خالص ولا بيتحسب في الإجمالي والعدد
    // A balance under this either way = settled: not shown at all and not counted in the totals / counts
    settleThreshold: 100,
    // ===== التصنيف بالترتيب: overrides الأول، وبعدين البلاستيك (اسم أو مجموعة)، وبعدين الخشب (مجموعة أو ورّد أصناف خشب
    // من erp.stock.wood أو أي صنف أوله woodItemPrefix)، والباقي بيستخبى. الأسامي بتتقارن بعد التوحيد (ة = ه، أ = ا، من غير مسافات)
    // Classification order: overrides first, then plastic (name or group), then wood (group, or supplied wood items from
    // erp.stock.wood or any item starting with woodItemPrefix); everything else is hidden. Names match after normalizing
    categories: {
      plastic: {
        title: "موردين البلاستيك",
        icon: "roll", // رسمة رول بلاستيك (SVG في SuppliersPage) - a plastic film roll drawing (SVG in SuppliersPage)
        color: "#14B8A6", // تيل - teal
        // القادسية + باك فور + أي اسم فيه "بلاستيك" - القادسية + باك فور + any name with "بلاستيك"
        nameKeywords: ["القادسية", "باك فور", "باكفور", "back for", "بلاستيك"],
        // مجموعات البلاستيك والتعبئة والشكاير - the plastic, packaging and sacks groups
        groups: ["موردين بلاستيك", "موردين مصنع التعبئة", "مواردين شكاير"],
      },
      wood: {
        title: "موردين الخشب",
        icon: "🪵",
        color: "#D97706", // كهرماني خشبي - wood amber
        groups: ["موردين اخشاب"],
        woodItemPrefix: "خشب",
      },
    },
    // نقل مورد بالإيد: "اسم المورد بالظبط": "wood" / "plastic" / "hidden" (hidden = ميظهرش)
    // Move a supplier by hand: "exact supplier name": "wood" / "plastic" / "hidden"
    overrides: {
      "اليمان باك": "plastic", // كرتون - cartons (packaging)
      "omar - test": "hidden", // حساب تجربة - a test supplier
      "teststststst": "hidden",
    } as Record<string, "wood" | "plastic" | "hidden">,
  },

  // ============================================================
  // صفحة "👥 العملاء" (/customers): قاعدة بيانات العملاء متقسمة بالمندوب والمنطقة - قراية بس من ERPNext
  // (الملاحظات والتاجات بس بتتحفظ عندنا في Redis، مش في ERPNext). برّه تقليب التلفزيون، بتتفتح من زرار في صفحة المناديب
  // The "👥 العملاء" page (/customers): the customer database by rep and area - read-only from ERPNext (only the notes
  // and tags are stored on our side, in Redis). Outside the TV rotation; opened from a button on the reps page
  // ============================================================
  customers: {
    cacheMinutes: 5, // السيرفر بيكلم ERPNext مرة كل 5 دقايق بالكتير - ERPNext is asked at most every 5 min
    // ===== حالة العميل (بتتستخدم في كل حتة: المؤشرات، كروت الخطوط، القوايم، التحليل، المراجعة) =====
    // نشط = اشترى مرة على الأقل آخر activeDays يوم
    // مش نشط = مشتراش آخر activeDays يوم، بس اشترى في آخر stoppedDays يوم
    // متوقف = مشتراش من أكتر من stoppedDays يوم (أو عمره ما اشترى)
    // جديد = أول شرا ليه في الشهر الحالي
    // Customer status (used everywhere: KPIs, route cards, lists, analysis, review): active = bought at least once in
    // the last activeDays days; not active = no purchase in activeDays but bought within stoppedDays; stopped = no
    // purchase for more than stoppedDays (or never bought); new = first purchase in the current month
    status: {
      activeDays: 30,
      stoppedDays: 60,
    },
    // ===== عجلة المناطق في صفحة الخط - the areas wheel on a route page =====
    wheel: {
      // كل منطقة شريحة لوحدها (حتى لو فيها عميل واحد). الحلقة الكبيرة بكلامها ثابتة؛ حلقة زينة صغيرة جوه بتلف ببطء
      // Every area is its own slice (even 1 customer). The big ring and its labels stay still; a small inner decorative ring turns
      spinSeconds: 60, // لفة كاملة لحلقة الزينة جوه (ومن غير لف لو الجهاز على "قلل الحركة") - one turn of the inner decorative ring
      spin: true, // false = حلقة الزينة ثابتة - a still inner ring
    },
    // زرار "🖨️ طباعة تقرير الخط" في هيدر الخط (التقرير نفسه شغال، الزرار بس مستخبي) - the route report button (hidden for now)
    showPrintButton: false,
    // "🛠️ مراجعة وتصحيح": كل تعديل بيتكتب في ERPNext على طول بيوزر الداشبورد (FACTORY_API_*، Sales User: Read/Write/Create
    // على Customer و Address و Contact، وCreate على Territory). اللي فشل بيفضل مستني ومعاه زرار «🔁 جرّب تاني»
    // "🛠️ مراجعة وتصحيح": every edit is written to ERPNext at once as the dashboard user; a failed one stays pending with a retry
    // ===== المحافظات: عمرها ما بتبقى "منطقة" (Territory اسمها محافظة = المنطقة من مدينة العنوان، وإلا "من غير منطقة") =====
    // Governorates: never an "area" (a governorate Territory = the area comes from the address city, else "no area")
    governorates: [
      "القاهرة", "الجيزة", "القليوبية", "الشرقية", "الإسكندرية", "المنوفية", "الغربية", "الدقهلية", "البحيرة", "كفر الشيخ", "دمياط",
      "بورسعيد", "الإسماعيلية", "السويس", "الفيوم", "بني سويف", "المنيا", "أسيوط", "سوهاج", "قنا", "الأقصر", "أسوان", "مطروح",
    ] as string[],
    // محافظات بتتعد "منطقة" لو مفيش منطقة أدق (Territory أو مدينة العنوان = المحافظة نفسها): بتظهر شريحة باسمها في العجلة
    // Governorates that count as the area when nothing finer exists (Territory or address city = the governorate itself)
    governorateAsArea: ["الشرقية"] as string[],
    // حذف / دمج / قفل عملاء من الداشبورد (بعد تأكيد). القفل في lib/erp.ts بيمنع أي إلغاء / مسح / تعديل لحركة في كل الأحوال،
    // ومسح عميل عليه حركات. الدمج = rename_doc + merge (ERPNext بينقل الفواتير من غير إلغاء). false = يتقفلوا تاني
    // Delete / merge / disable customers from the dashboard (after a confirm). The lock in lib/erp.ts refuses any transaction
    // cancel / delete / change in every case, and deleting a customer with transactions. false = locked again
    allowDestructive: true,
    // زرار "🛠️ مراجعة وتصحيح" في هيدر كل خط (بعدده). false = يستخبى لما المراجعة تخلص - the review button in each route header
    showReview: true,
    // أسباب النقل للسلة (السلة بتخبي العميل من الداشبورد بس، ERPNext مش بيتغير) - reasons for moving to the basket (dashboard only)
    basketReasons: ["مقفول", "مش بيتعامل", "نقل لمندوب تاني", "أخرى"] as string[],
    // تابات السلة: "⏳ تحت الانتظار" = اتنقل من أقل من basketWaitDays يوم. "🕰️ من فترة كبيرة" = في السلة basketWaitDays يوم
    // وأكتر، أو مشتراش من basketNoBuyDays يوم وأكتر (مرشحين يتقفلوا في ERPNext)
    // The basket tabs: "waiting" = moved under basketWaitDays ago; "long ago" = basketWaitDays+ in the basket, or no
    // purchase for basketNoBuyDays+ (candidates to close in ERPNext)
    basketWaitDays: 30,
    basketNoBuyDays: 180,
    // مندوب العميل = اللي عمل له أكتر فواتير آخر repLookbackDays يوم (بمخزن العربية) - the rep with most invoices lately
    repLookbackDays: 90,
    // لون كل مندوب (بالـ id بتاعه في sales.reps) - each rep's color (by his id in sales.reps)
    repColors: { ibrahim: "#EE7000", karim: "#2F80ED", islam: "#16A34A", mostafa: "#A855F7", ...Object.fromEntries(EXTRA_REPS.map((r) => [r.id, r.color])) } as Record<string, string>,
    // ===== الخطوط (صفحة العملاء الرئيسية): كارت لكل مندوب بالترتيب ده، وname = اسم الخط اللي بيظهر (غيّره براحتك) =====
    // الترتيب: الأقدم الأول (كل العربيات بدأت في ERPNext يوم 2025-09-01، فمبدئيا بترتيب رقم العربية - رتّبهم زي ما تحب)
    // Routes (the customers landing page): a card per rep in this order; name = the route label shown (rename freely).
    // Order: most senior first (all vans started in ERPNext on 2025-09-01, so for now by van number - reorder as you like)
    routes: [
      { repId: "mostafa", name: "خط 1" }, // مصطفى اليمنى - سوزوكي 1
      { repId: "karim", name: "خط 2" }, // كريم عوض - سوزوكي 2
      { repId: "islam", name: "خط 3" }, // اسلام عوض - سوزوكي 3
      { repId: "ibrahim", name: "خط 4" }, // ابراهيم وصفى - سوزوكي 4
      ...EXTRA_REPS.map((r) => ({ repId: r.id, name: `خط ${r.line}` })),
    ] as { repId: string; name: string }[],
    // تثبيت مندوب لعميل بالإيد: "كود العميل في ERPNext": "id المندوب" (مثلا "CUST-0012": "karim")
    // Pin a customer to a rep by hand: "ERPNext customer id": "rep id"
    // العميل اللي ملوش مندوب أو اشترى من أكتر من عربية آخر 90 يوم = "عميل مش متظبط" ومش بيظهر جوه الخطوط لحد ما يتثبت هنا
    // A customer with no rep, or who bought from 2+ vans in the last 90 days, is "not settled" and stays out of the
    // routes until pinned here
    repOverrides: {} as Record<string, string>,
    // ===== المنطقة ← الخط: لعميل ملوش مندوب، أو عميل جديد من الشيت مندوبه مش بتاع منطقته. التثبيت بالإيد دايمًا بيغلب =====
    // اتبنت من الداتا (2026-11-29): كل منطقة ← المندوب اللي عامل فيها أكتر فواتير (⚠ = أقل من 70% من فواتير المنطقة). عدّل براحتك
    // Area → route: for a customer with no rep, or a new sheet customer whose sheet rep is not his area's. Manual pins always
    // win. Built from the data: each area → the rep with most invoices there (⚠ = under 70% of the area's invoices). Edit freely
    areaRoutes: {
      // خط 1 — مصطفى اليمنى
      "العبور": "mostafa", "السلام": "mostafa", "مدينة نصر": "mostafa", "بدر": "mostafa", "المؤسسة": "mostafa", "عرب جهينه": "mostafa",
      "التجمع الاول": "mostafa", "الشروق": "mostafa", "كفر سندوه": "mostafa", "جسر السويس": "mostafa", "عزبة الزهار": "mostafa", "مساكن ابو زعبل": "mostafa",
      "شارع السوق": "mostafa", "ش المؤسسة": "mostafa", "ش العشرين": "mostafa", "مدينة الامل": "mostafa", "النهضة": "mostafa", "ش اسكندرية": "mostafa",
      "العزبة": "mostafa", "عرب الصوالحة": "mostafa", "عرب العليقات": "mostafa", "باسوس": "mostafa", "ميت كنانة": "mostafa", "مؤسسة الزكاة": "mostafa",
      "حلوان": "mostafa", "ش الزهور": "mostafa", "القلزم": "mostafa", "المنشية": "mostafa", "الشوبك": "mostafa", "عرب التربة": "mostafa", // ⚠ المنشية 5/8
      "كقر الشوبك": "mostafa", "عزبه الهجانه": "mostafa", "مول مصر": "mostafa", "الوايلي": "mostafa", "عزبة الرمل": "mostafa", "موقف الاتوبيس": "mostafa", // ⚠ عزبة الرمل 2/3
      "ش احمد عرابي": "mostafa", "كفر الشوبك": "mostafa", "طوخ": "mostafa", "الفيروز حي 14": "mostafa", "العرب": "mostafa", "ش المجازر": "mostafa",
      "بركة السبع": "mostafa",
      // خط 2 — كريم عوض
      "العاشر": "karim", "ابو حماد": "karim", "المقطم": "karim", "المعادي": "karim", "بلبيس": "karim", "ابو سمران": "karim",
      "سنهوا": "karim", "ابو كير": "karim", "انشاص": "karim", "الصحافة": "karim", "ش ابو عوض": "karim", "مسجد زاد العماد": "karim",
      "فاقوس": "karim", "منيا القمح": "karim", "مشتول": "karim", "ش المرور": "karim", "يجوار المحطة": "karim", "ش الرئيسي": "karim", // ⚠ ش المرور 9/14
      "ش.الاندلس": "karim", "الزوامل": "karim", "صقر قريش": "karim", "طريق المرور": "karim", "الشيخ جبيل": "karim", "بجوار فرع اورانج": "karim",
      "التفتيش": "karim", "مجمع المدارس": "karim", "كفر صقر": "karim", "حى الاسمرات": "karim", "كفر ابو حسين": "karim", "المجاورة15": "karim",
      "المجاورة2": "karim", "حوض الندى": "karim", "العزازى": "karim", "كوبرى الساحة": "karim", "طريق الصالحية": "karim", "شارع الحمام": "karim",
      "الزقاززيق": "karim", "ش المنشية": "karim", "صنيه 14": "karim", "ابو كبير": "karim", "الغردقة": "karim", "طريق بلبيس": "karim",
      "ش السوق": "karim",
      // خط 3 — اسلام عوض
      "الوراق": "islam", "حدائق الاهرام": "islam", "اكتوبر": "islam", "الاهرام": "islam", "حدائق اكتوبر": "islam", "فيصل": "islam", // ⚠ حدائق اكتوبر 41/70
      "الزاوية": "islam", "الهرم": "islam", "المهندسين": "islam", "الشرابية": "islam", "الكوم الاحمر": "islam", "الزاوية الحمرا": "islam",
      "حدائق القبة": "islam", "الشيخ زايد": "islam", "الدقي": "islam", "السيدة زينب": "islam", "قليوب": "islam", "النزهه2": "islam", // ⚠ النزهه2 1/2
      "ش60": "islam",
      // خط 4 — ابراهيم وصفى
      "المرج": "ibrahim", "ابو زعبل": "ibrahim", "القلج": "ibrahim", "الخصوص": "ibrahim", "عين شمس": "ibrahim", "الخانكة": "ibrahim",
      "الجبل": "ibrahim", "شبرا الخيمة": "ibrahim", "مسطرد": "ibrahim", "الحلمية": "ibrahim", "المطرية": "ibrahim", "العكرشة": "ibrahim",
      "بهتيم": "ibrahim", "23 يوليو": "ibrahim", "عرب العيايدة": "ibrahim", "عزبة الابيض": "ibrahim", "مصر الجديدة": "ibrahim", "سرياقوس": "ibrahim",
      "مسطر": "ibrahim", "ش الجديد": "ibrahim", "ش الصرف": "ibrahim", "ش بطن الجبل": "ibrahim", "ش النبراوى": "ibrahim", "شبرا": "ibrahim",
      "شبرة الخيمه": "ibrahim", "شبرا مصر": "ibrahim", "ش الرشاح": "ibrahim", "عزبة عويس": "ibrahim", "الزقازيق": "ibrahim", "النزهة": "ibrahim", // ⚠ الزقازيق 7/12
      "شارع البترول": "ibrahim", "كمال الشافعى": "ibrahim", "ش.27": "ibrahim", "ش دغث": "ibrahim", "ش23": "ibrahim", "حلمية الزيتون": "ibrahim",
      "ش الصبون": "ibrahim", "الجبل الاصفر": "ibrahim", "ش الشعراوى": "ibrahim", "ش الجزيرة": "ibrahim", "ش البحر": "ibrahim", "ش الفرن": "ibrahim", // ⚠ الجبل الاصفر 4/6
      "ش الكبلات": "ibrahim", "نفق العزبا البيضا": "ibrahim", "الاميرية": "ibrahim", "النزهة الجديدة": "ibrahim", "المرج القديمة": "ibrahim", "ش شبرا": "ibrahim", // ⚠ ش شبرا 2/3
      "ش المعهد الدينى": "ibrahim", "ش المستشفى": "ibrahim", "الامرية": "ibrahim", "العشرين": "ibrahim", "ش الاربعين": "ibrahim", "ش الشركات": "ibrahim",
      "ش البترول": "ibrahim", "ش على الصعيدي": "ibrahim",
    } as Record<string, string>,
    // لو المنطقة مش في الخريطة: المحافظة ← الخط (بس المحافظات اللي أغلبها مندوب واحد؛ القاهرة متقسمة فمش هنا)
    // When the area is not mapped: governorate → route (only governorates mostly served by one rep; Cairo is split, so it is not here)
    governorateRoutes: { "الشرقية": "karim", "الجيزة": "islam", "القليوبية": "ibrahim" } as Record<string, string>,
    // ===== جملة / قطاعي (صفحة كل خط) =====
    // ERPNext مفيهوش علامة واضحة (قايمة أسعار واحدة "Standard Selling"، و820 عميل من غير مجموعة)، فالتقسيم بالترتيب ده:
    //   1) segmentOverrides تحت (بالإيد)  2) مجموعة العميل في groups  3) متوسط الباكت في الفاتورة (من الأول) ≥ minAvgPackets = جملة
    // الداتا: 627 من 965 عميل خطوط متوسطهم أقل من 5 باكت، والعدد بيقل جامد بعد 10 (كبار العملاء متوسطهم 35، تجزئة 3)
    // Wholesale / retail (each route page). ERPNext has no clear mark (one price list, 820 customers without a group), so:
    //   1) segmentOverrides below (by hand)  2) the customer group in `groups`  3) average packets per invoice (all
    //   time) ≥ minAvgPackets = wholesale. Data: 627 of 965 route customers average under 5 packets; it thins out after 10
    segmentRule: {
      minAvgPackets: 10, // متوسط الفاتورة بالباكت من هنا وفوق = جملة - from this average (packets per invoice) up = wholesale
      groups: { "كبار العملاء": "جملة", "تجزئة": "قطاعي" } as Record<string, "جملة" | "قطاعي">, // مجموعة ERPNext ← النوع
    },
    // تثبيت جملة / قطاعي لعميل بالإيد: "كود العميل في ERPNext": "جملة" أو "قطاعي" (بيغلب على المجموعة والمتوسط)
    // Pin wholesale / retail by hand: "ERPNext customer id": "جملة" | "قطاعي" (wins over the group and the average)
    segmentOverrides: {} as Record<string, "جملة" | "قطاعي">,
    // ===== الموزعين (كارت "🚛 الموزعين"): كود العميل في ERPNext بالظبط. مش بيتحسبوا جوه الخطوط ولا في "مش متظبطين" =====
    // فيه كمان "احمد حسان - 1" و"حماده العزباوي تعبئة" في ERPNext - لو نفس الموزع ضيفهم هنا
    // Distributors (the "🚛 الموزعين" card): exact ERPNext customer ids; not counted in the routes nor in "not settled".
    // ERPNext also has "احمد حسان - 1" and "حماده العزباوي تعبئة" - add them here if they are the same distributor
    distributors: ["عمرو خاطر", "محمد عادل حمزة", "اسامه شبرا", "حماده العزباوي", "احمد حسان"] as string[],
    distributorGroups: ["موزع"] as string[], // أي عميل في المجموعة دي = موزع (مش موجودة في ERPNext لسه) - any customer in this group
    distributorColor: "#06B6D4", // لون كارت الموزعين - the distributors card color
    // التاجات الجاهزة في ملاحظات العميل - the ready-made tags in a customer's notes
    tags: ["عميل مهم", "بيدفع متأخر", "بيدفع كاش", "محتاج متابعة", "زبون جديد"] as string[],
    // ===== "🧠 تحليل واقتراحات": قواعد ثابتة من الداتا (من غير AI) - rule-based insights from the data (no AI) =====
    // الشهر ده بيتقارن بالشهر اللي فات لحد نفس اليوم - this month is compared with last month up to the same day
    insights: {
      minAreaPackets: 50, // منطقة أقل من كده (الشهر ده والشهر اللي فات) مش بتتحسب في النمو - smaller areas skip growth
      growthUpPercent: 20, // نمو أكتر من كده = 📈 - growth above this = up
      growthDownPercent: -20, // نزول أكتر من كده = 📉 "زوّد زيارات" - a drop below this = down
      lostMinCustomers: 3, // كام عميل متوقف (اشتروا آخر 90 يوم ووقفوا) في منطقة عشان تبقى "بتخسر عملاء" - lost customers per area
      highDebtAmount: 20000, // مديونية منطقة أكتر من كده (ج.م) = عالية - an area's debt above this (EGP) = high
      highDebtRatio: 0.5, // أو المديونية أكتر من نص مبيعات آخر 3 شهور - or debt above half of the last 3 months' sales
      avgOrderMinInvoices: 5, // منطقة محتاجة كام فاتورة آخر 3 شهور عشان متوسط الفاتورة يتحسب - invoices needed for the average
      // "انقل منطقة" بس لو المندوب التاني عنده لحد 40% من عملاء المنطقة دي (أكتر = مشاركة، مش نقل)
      // "move area" only when the second rep has up to 40% of that area's customers (more = shared, not a move)
      moveMaxShare: 0.4,
      overlapMinCustomers: 2, // كل مندوب لازم يبقى عنده كده عملاء على الأقل في المنطقة عشان تبقى "تداخل" - per rep, for an overlap
      segmentLostMin: 10, // كام عميل جملة / قطاعي وقفوا في خط عشان يطلع اقتراح - stopped wholesale / retail customers per route
      maxSegmentSuggestions: 6, // أكتر عدد اقتراحات جملة / قطاعي (الأهم الأول) - the most wholesale / retail suggestions (worst first)
      areaSuggestionsFirst: 4, // اقتراحات الجملة / القطاعي والموزعين بتيجي بعد أول كام اقتراح مناطق - they come after this many area ones
      maxSuggestions: 20, // أكتر عدد اقتراحات - the most suggestions shown
    },
  },

  pages: {
    autoRotate: true, // true = الصفحات تتقلب لوحدها، false = تفضل ثابتة - true = pages switch by themselves
    // title = اسم الصفحة اللي بيظهر في نص الهيدر - title = page name shown in the center of the header
    // durationSeconds = الصفحة دي تفضل كام ثانية قبل ما تتقلب للي بعدها - seconds on screen before the next page
    // لو حد داس على الأسهم الصفحة بتتقلب والعداد بيبدأ من الأول - a manual switch restarts the timer
    // ترتيب الصفحات - عشان تفتح صفحة معينة على التلفزيون اكتب في اللينك ?page=2
    // Page order - open a specific page directly with ?page=2 in the URL
    list: [
      // نفس ترتيب كروت الرئيسية بالظبط (home.tiles): كل كارت = صفحة، ورقمها = مكانه. inRotation: false = الأسهم والنقط والسحب بس
      // Exactly the launcher tiles' order (home.tiles): every tile is a page and its number is its place. inRotation: false =
      // arrows / dots / swipe only, the TV auto-rotation skips it
      { id: "home", title: "الرئيسية", durationSeconds: 60 }, // من غير رقم - not numbered
      { id: "main", title: "الحضور", durationSeconds: 60 }, // 1
      { id: "treasury", title: "الخزنة الرئيسية", durationSeconds: 60 }, // 2
      { id: "wallets", title: "انستا والمحافظ", durationSeconds: 60 }, // 3
      { id: "debtors", title: "المدينون المتنوعون", durationSeconds: 60, inRotation: false }, // 4
      { id: "charity", title: "الصدقات", durationSeconds: 60 }, // 5
      { id: "suppliers", title: "الموردين", durationSeconds: 60, enabled: true }, // 6
      { id: "production", title: "الإنتاج والأفران", durationSeconds: 60 }, // 7
      { id: "stock", title: "أرصدة المخازن", durationSeconds: 60 }, // 8
      { id: "sales", title: "مبيعات المناديب", durationSeconds: 60 }, // 9
      { id: "customers", title: "العملاء", durationSeconds: 60, inRotation: false }, // 10: عنوانها /customers - lives at /customers
      { id: "audit", title: "إدارة المصنع", durationSeconds: 60, enabled: true, inRotation: false, adminOnly: true }, // 11: الأدمن + users.managers - the admins + managers
      { id: "sell", title: "أبلكيشن البيع", durationSeconds: 60, inRotation: false }, // 12
      { id: "website", title: "ويب سايت المصنع", durationSeconds: 60, enabled: true, inRotation: false }, // 13
      { id: "whatsapp", title: "واتساب", durationSeconds: 60, enabled: true, inRotation: false }, // 14
      { id: "month", title: "ملخص الشهر", durationSeconds: 60, inRotation: false }, // 15
      // متوقفة — غيّرها لـ true لو عايز ترجّعها
      { id: "distributors", title: "الموزعين", durationSeconds: 60, enabled: false }, // الموزعين - distributors (disabled)
    ] as ConfigPage[],
    // اللينكات القديمة بالرقم (?page=2) كانت بالترتيب ده: بتفضل تفتح نفس الصفحات - old links by number used this order: they keep opening the same pages
    oldNumbers: ["home", "main", "treasury", "wallets", "charity", "whatsapp", "audit", "suppliers", "production", "stock", "sales", "website"] as string[],
  },

  // ============================================================
  // صفحة البداية (الصفحة 1 في pages.list، و/home بيفتحها) - كروت كبيرة للمس، كل كارت بيفتح صفحة
  // The launcher (page 1 in pages.list; /home opens it) - big touch tiles, each opens a page
  // - tiles = الكروت بالترتيب (من اليمين، 4 في الصف). امسح سطر = الكارت يختفي والشبكة تتظبط لوحدها
  // - href = الصفحة اللي بتتفتح (?page=<id> من pages.list، و&open=treasury بيفتح لوحة الخزنة، والصفحات القديمة ?view=month-summary / debtors لسه بتفتح)
  // - art = الرسمة (attendance, stock, production, sales, wallets, treasury, charity, suppliers, customers,
  //   whatsapp, month, rep)، color = لون الكارت، newTab = يفتح في تاب جديد
  // - metric = الرقم الحي اللي تحت الاسم (من نفس الـ APIs، كل refreshSeconds): attendance, wood, production,
  //   packaged, sales, wallets, treasury, charity, suppliers, customers (كل العملاء), whatsapp, productionMonth, none
  // - returnSeconds = الصفحة اللي اتفتحت من كارت بتفضل المدة دي وبعدين ترجع لصفحة البداية (أي لمسة بتبدأ العد من الأول)
  // tiles in order (from the right, 4 per row); delete a line and the grid rebalances (a short last row is centered).
  // A page opened from a tile stays returnSeconds, then goes back to the launcher (any touch restarts the count)
  // ============================================================
  home: {
    refreshSeconds: 60, // الأرقام بتتحدث كل دقيقة - numbers refresh every minute
    returnSeconds: 120, // دقيقتين من غير لمس = رجوع لصفحة البداية (ملخص الشهر ليه stayOpenSeconds + "خلصت؟") - 2 min untouched = back
    // حدث وإحنا على الرئيسية (طرحة / واتساب): الشاشة بتروح لصفحته وتقف عليه المدة دي وبعدين ترجع للرئيسية
    // An event while on the launcher (kiln / WhatsApp): jump to its page, hold this long, then back to the launcher
    eventSeconds: 15,
    // كام كارت في كل صف (من فوق لتحت)، والمجموع = عدد الكروت. فاضي = توزيع تلقائي
    // How many tiles per row (top to bottom), summing to the tile count. Empty = automatic
    rows: [5, 5, 5] as number[],
    tiles: [
      // الصف الأول (يمين ← شمال): الحضور، الخزنة، انستا، المدينون المتنوعون، الصدقات - row 1 (right → left)
      { id: "main", title: "الحضور (HR)", href: "/?page=main", art: "attendance", color: "#FF7A00", metric: "attendance" },
      { id: "treasury", title: "الخزنة الرئيسية", href: "/?page=treasury", art: "treasury", color: "#22C55E", metric: "treasury" },
      { id: "wallets", title: "انستا والمحافظ", href: "/?page=wallets", art: "wallets", color: "#A78BFA", metric: "wallets" },
      { id: "debtors", title: "المدينون المتنوعون", href: "/?page=debtors", art: "debtors", color: "#EAB308", metric: "debtors" },
      { id: "charity", title: "الصدقات", href: "/?page=charity", art: "charity", color: "#EC4899", metric: "charity" },
      // الصف التاني: الموردين، الإنتاج، المخازن، المناديب، العملاء - row 2
      { id: "suppliers", title: "الموردين", href: "/?page=suppliers", art: "suppliers", color: "#F59E0B", metric: "suppliers" },
      { id: "production", title: "الإنتاج والأفران", href: "/?page=production", art: "production", color: "#3B82F6", metric: "production" },
      { id: "stock", title: "أرصدة المخازن", href: "/?page=stock", art: "stock", color: "#C8873A", metric: "packaged" },
      { id: "sales", title: "مبيعات المناديب", href: "/?page=sales", art: "sales", color: "#38BDF8", metric: "sales" },
      { id: "customers", title: "العملاء", href: "/customers", art: "customers", color: "#14B8A6", metric: "customers" },
      // الصف التالت: كل كارت بيظهر لأصحاب صفحته بس، والصفوف بتتوزع لوحدها - row 3: each tile shows to its page's holders only; the rows rebalance
      { id: "audit", title: "إدارة المصنع", href: "/?page=audit", art: "control", color: "#F97316", metric: "control" },
      { id: "sell", title: "أبلكيشن البيع", href: "/?page=sell", art: "sell", color: "#F43F5E", metric: "sell" },
      { id: "website", title: "ويب سايت المصنع", href: "/?page=website", art: "website", color: "#6366F1", metric: "website" },
      { id: "whatsapp", title: "واتساب", href: "/?page=whatsapp", art: "whatsapp", color: "#25D366", metric: "whatsapp" },
      { id: "month", title: "ملخص الشهر", href: "/?page=month", art: "month", color: "#8B5CF6", metric: "productionMonth" },
    ] as HomeTileConfig[],

    // ===== 💳 المدينون المتنوعون (كارت + صفحة دواير، مش في التقليب) - sundry debtors (a tile + a circles page, not rotated) =====
    // الرصيد الختامي لحد النهارده من GL Entry (المدين − الدائن، من غير الملغي) - نفس طريقة الخزنة والصدقات. قراية بس.
    // لو الحساب مجموعة: دايرة لكل حساب تحته (والمجموعة اللي تحته بتتجمع فيه)؛ لو حساب عادي: دايرة لكل طرف (party)
    // رصيده مش صفر، الأكبر الأول. الأسامي مش متكتبة: أي حساب / طرف جديد بيظهر لوحده
    // The closing balance up to today from GL Entry (debit − credit, no cancelled) - same as the treasury / charity.
    // Read-only. A group account: one circle per child account (a child group rolls up its sub-accounts); a ledger:
    // one circle per party with a non-zero balance, biggest first. No names hardcoded: a new account / party shows up
    debtors: {
      account: "1350 - مدينون متنوعون - AC", // الاسم الكامل زي دليل الحسابات - the full name as in the Chart of Accounts
      cacheSeconds: 60,
    },

    // ===== ملخص الشهر (الدواير) - the month summary circles =====
    // الصيانة من GL Entry الشهر ده (قراية بس): كل رقم = مجموع (مدين − دائن) على الحسابات دي. غيّر الأسامي هنا لو عايز
    // تضيف أو تشيل حساب (لازم الاسم الكامل زي ما هو في دليل الحسابات)
    // Maintenance from this month's GL Entries (read-only): each number = sum(debit − credit) on these accounts. Edit
    // the names here to add / remove an account (the full name exactly as in the Chart of Accounts)
    monthSummary: {
      // الشاشة بتفضل مفتوحة المدة دي، وبعدين بتسأل "خلصت؟" - لو محدش رد في askSeconds بترجع لصفحة البداية لوحدها
      // The view stays open this long, then asks "خلصت؟"; no answer within askSeconds = back to the launcher
      stayOpenSeconds: 120, // دقيقتين - 2 minutes
      askSeconds: 15,
      // ===== إجمالي الوارد / إجمالي المنصرف =====
      // كل جنيه دخل / خرج من الحسابات دي الشهر ده (من GL Entry). التحويل بين حسابين من دول (خزنة ← محفظة، بنك ← بنك)
      // مش بيتحسب لا وارد ولا منصرف: كل مستند بيتصفّى على كل الحسابات دي مع بعض (المدين − الدائن)، فاللي اتنقل جوه
      // بيلغي نفسه. الشيكات (1320 أوراق القبض، 1330 تحت التحصيل، 1340 مرتدة) مش هنا: الفلوس بتتحسب لما تنزل البنك.
      // التفاصيل لكل حساب بتتطبع في الكونسول (السيرفر + المتصفح) مع كل تحديث
      // Total in / total out: every pound into / out of these accounts this month (GL Entry). A transfer between two of
      // them (treasury → wallet, bank → bank) counts as neither: each voucher is netted across all of them together
      // (debit − credit), so internal moves cancel out. Cheques (1320 / 1330 / 1340) are left out: the money counts
      // when it lands in a bank. The per-account breakdown is printed in the console (server + browser) on every update
      moneyAccounts: [
        // الخزنة والكاش وفوري وخزن المحافظ - the treasury, cash wallets, Fawry and the wallet boxes
        "1110 - الخزينة - AC",
        "1111 - كاش حمادة شاهين - AC",
        "1112 - كاش الحاج اشرف - AC",
        "1113 - كاش كريم عوض - AC",
        "1114 - ماكينة فوري - AC",
        "1115 - خزنة كريم عوض - AC",
        "1116 - خزنة مصطفي اليمني - AC",
        "1117 - خزنة ابراهيم وصفى - AC",
        "1118 - خزنة مصطفى الصافورى - AC",
        "1119 - كاش زياد عوض - AC",
        "1120 - كاش يوسف عاطف - AC",
        "1121 - خزنة المصنع - AC",
        "1122 - كاش مصطفى اليمني - AC",
        "1123 - كاش إسلام عوض - AC",
        // 🧾 التسوية بتاعة كل مندوب (فلوس قديمة / من غير فاتورة): النقل من الخزنة ليها وتوريدها مش وارد ولا منصرف
        // Each rep's تسوية (old / no-invoice money): moving it from the box and depositing it is neither in nor out
        "تسوية خزنة - كريم عوض - AC",
        "تسوية خزنة - مصطفى اليمنى - AC",
        "تسوية خزنة - ابراهيم وصفى - AC",
        "تسوية خزنة - اسلام عوض - AC",
        // البنوك (انستاباي = 1202 / 1206) - the banks (InstaPay = 1202 / 1206)
        "1201 - 1013 الاستثمار العربي - AC",
        "1202 - الاهلى العائد اليومى - AC",
        "1203 - الاهلي الخانكة - AC",
        "1204 - الاهلي الموردين - AC",
        "1205 - الاهلي النقدي - AC",
        "1206 - الاهلي بلاتنيوم - AC",
        "1207 - الاهلي شهاده - AC",
        "1208 - الاهلي جاري بدون عائد - AC",
        "1209 - العربي الشخصي - AC",
        "1210 - العربي ايسي جرو - AC",
        "1211 - العربي مصنع - AC",
        "1212 - القاهرة ائتمان - AC",
        "1213 - المشرق - AC",
        "1214 - المشرق فائدة - AC",
        "1215 - بنك البركة - AC",
        "1216 - بنك كريداجري كول - AC",
        "1217 - سي اي بي - AC",
        "1218 - بنك الاستثمار 1001 - AC",
        "سي اي بي شخصي - AC",
        "Bank Account - AC",
      ] as string[],
      // ===== فحم طالع من الأفران =====
      // من Stock Entry "Manufacture" اللي بتصرف خشب (الخشب ← شكاير فحم): كل صنف من مجموعة itemGroup طلع منها بالكيلو
      // (من وحدة "كيلو جرام" في الصنف، زي شيكارة 14 ك = 14 كيلو)، ناقص أي فحم من نفس المجموعة اتصرف في نفس المستند
      // Charcoal out of the kilns: from "Manufacture" Stock Entries that consume wood (wood → charcoal sacks): every
      // itemGroup item they produce, in kg (from the item's "كيلو جرام" UOM, e.g. شيكارة 14 ك = 14 kg), minus any
      // charcoal of that group the same entry consumes
      charcoal: { itemGroup: "منتج تام", kgUom: "كيلو جرام" },
      accounts: {
        // صيانة عربيات - vehicle maintenance
        // (حسابات قريبة ممكن تضيفها: "5241 - محروقات - AC"، "5221 - سيارة الحاج - AC"، "5246 - ايجارات سيارات النقل - AC")
        vehicleMaintenance: ["5242 - مصاريف سيارات - AC"],
        // صيانة مصنع: الصيانة + صيانة المباني والأصول + الأفران - factory maintenance: maintenance, buildings & assets, kilns
        factoryMaintenance: ["5234 - صيانة - AC", "5247 - صيانة مباني واصول - AC", "5210 - افران - AC"],
      },
    },
  },

  // ============================================================
  // الخزن والمحافظ (الصفحة 5) - كاش / فودافون كاش / فوري، قراية بس من ERPNext
  // Cash wallets / Vodafone Cash / Fawry (page 5), read-only from ERPNext
  // - الرصيد = رصيد الحساب النهارده بنفس طريقة كارت الخزنة في الصفحة 1 (get_balance_on)
  // - وارد اليوم = مجموع المدين، منصرف اليوم = مجموع الدائن من GL Entry للحساب النهارده (بتوقيت القاهرة)
  // - آخر حركة = آخر قيد GL Entry للحساب (مدين = وارد، دائن = منصرف)
  // - كل محفظة بتتربط برقم الحساب (account_number) في شركة company، مش بالاسم. لو الرقم لسه مش موجود في ERPNext
  //   الكارت بيكتب "مش مربوط بحساب في ERPNext" ولما الحساب يتعمل بيتربط لوحده
  // - kind: "cash" = محفظة كاش (أيقونة محفظة وفلوس)، "fawry" = ماكينة دفع (أيقونة ماكينة وكارت)
  // - لو ERPNext وقع بيفضل آخر رقم نجح مع "غير متصل"، ولو مفيش الكارت يكتب "غير متصل" (مش أصفار)
  // Balance = get_balance_on as of today (same as the page 1 treasury card); today's in/out = GL Entry
  // debit/credit today; last movement = the latest GL Entry. Each wallet is linked by its ERPNext
  // account_number in `company`; a number that doesn't exist yet shows "not linked" and links itself once
  // created. On failure the last good value stays with "غير متصل" (never fake zeros)
  // ============================================================
  wallets: {
    cacheSeconds: 60, // السيرفر بيكلم ERPNext مرة كل 60 ثانية بالكتير - ERPNext is asked at most once per 60 s
    company: "ALSafwa Coal", // الشركة اللي بندوّر فيها على أرقام الحسابات - the company whose account numbers are used
    // 10 كروت، 5 في الصف، بالترتيب ده (من اليمين) - 10 cards, 5 per row, in this order (from the right)
    // label = الاسم اللي بيظهر على الشاشة بالظبط، accountNumber = رقم الحساب في دليل الحسابات
    // kind = cash (محفظة كاش، أخضر) / fawry (ماكينة فوري) / bank (حساب بنك عليه InstaPay، بنفسجي)
    // bankChip = الكلمة الصغيرة تحت اسم حساب البنك
    // label = the name shown on screen exactly, accountNumber = the account number in the Chart of Accounts,
    // kind = cash / fawry / bank (a bank account used for InstaPay, violet); bankChip = the small chip under a bank name
    // vodafoneNumbers = أرقام فودافون كاش على المحفظة دي: بتظهر تحت اسمها في تطبيق المناديب (الضغط بينسخ الرقم)
    // وبتتطبع على الفاتورة لما العميل يدفع عليها. اكتب الرقم 11 رقم زي ما هو
    // vodafoneNumbers = the Vodafone Cash numbers on this wallet: shown under its name in the rep app (tap = copy) and
    // printed on the receipt when the customer pays into it. Write the 11 digits as is
    // opensOn = 🔒 المحفظة مقفولة لحد 00:00 القاهرة يوم كذا: بتبان رمادي ومش بتتختار، وبتفتح لوحدها. phoneEditable = الأدمن بيكتب
    // رقمها من الكارت نفسه (متخزن في «إدارة المصنع»، مش هنا)
    // opensOn = locked until Cairo 00:00 of that day: greyed and not selectable, then opens by itself. phoneEditable = the
    // admin writes its number on the card itself (stored with the control page's data, not here)
    accounts: [
      // رقمين فودافون كاش على محفظة الحاج أشرف - two Vodafone Cash numbers on this wallet
      { label: "كاش الحاج أشرف", accountNumber: "1112", kind: "cash", vodafoneNumbers: ["01003116858", "01017791711"] }, // 1112 - كاش الحاج اشرف - AC
      { label: "كاش أ. حمادة", accountNumber: "1111", kind: "cash", vodafoneNumbers: ["01009714089"] }, // 1111 - كاش حمادة شاهين - AC
      { label: "كاش زياد عوض", accountNumber: "1119", kind: "cash", vodafoneNumbers: ["01003965158"] }, // 1119 - كاش زياد عوض - AC
      // لسه مش متعمل في ERPNext - الكارت بيكتب "مش مربوط" لحد ما يتعمل - not created yet; shows "not linked" until it exists
      { label: "كاش يوسف عاطف", accountNumber: "1120", kind: "cash", vodafoneNumbers: ["01020953904"] },
      // محافظ لوحدها، مش خزن المناديب (1116 / 1118) - separate wallets, not the reps' boxes (1116 / 1118)
      { label: "كاش مصطفى اليمني", accountNumber: "1122", kind: "cash", opensOn: "2027-01-01", phoneEditable: true }, // 1122 - كاش مصطفى اليمني - AC
      { label: "كاش إسلام عوض", accountNumber: "1123", kind: "cash", opensOn: "2027-01-01", phoneEditable: true }, // 1123 - كاش إسلام عوض - AC
      { label: "كاش كريم عوض", accountNumber: "1113", kind: "cash", vodafoneNumbers: ["01097012948"] }, // 1113 - كاش كريم عوض - AC (اسمه في ERPNext "كاش محمود عوض")
      { label: "فوري", accountNumber: "1114", kind: "fawry" }, // 1114 - ماكينة فوري - AC
      // حسابات البنك الأهلي (تحت 1200 - البنوك) اللي عليها InstaPay - the Al Ahly accounts (under 1200) used for InstaPay
      { label: "انستاباي الحاج أشرف — الأساسية", accountNumber: "1206", kind: "bank", bankChip: "InstaPay · الأهلي" }, // 1206 - الاهلي بلاتنيوم - AC
      { label: "انستاباي الحاج أشرف — العائد اليومي", accountNumber: "1202", kind: "bank", bankChip: "InstaPay · الأهلي" }, // 1202 - الاهلى العائد اليومى - AC
    ] as { label: string; accountNumber: string; kind: "cash" | "fawry" | "bank"; bankChip?: string; vodafoneNumbers?: string[]; opensOn?: string; phoneEditable?: boolean }[],
  },

  // ============================================================
  // المبيعات (صفحة مبيعات المناديب وصفحة الموزعين) - من فواتير البيع (Sales Invoice) المعتمدة بس
  // Sales (reps page and distributors page) - from submitted Sales Invoices only
  // - الفترة = الشهر ده من يوم 1 لحد النهارده بتوقيت القاهرة، والمرتجعات (is_return) بتتطرح لوحدها
  // - الرقم بالباكت: كل وحدة من أصناف المنتجات المعبأة = باكت (زي صفحة المخازن، الكرتونة "كامل" = باكت)
  //   ولو صنف لازم يتحسب بأكتر من باكت اكتبه في packetsPerUnit
  // - البيانات بتتجاب من ERPNext مرة كل cacheSeconds (البيع بيتسجل تاني يوم)، ولو ERPNext وقع بتفضل آخر
  //   بيانات نجحت مع "غير متصل"، ولو مفيش الكارت يكتب "غير متصل" (مش أصفار)
  // Period = this month (Cairo) to today, returns subtracted. Packets: one unit of a packaged item = one packet
  // (like the stock page); override in packetsPerUnit. Fetched once per cacheSeconds; on failure the last good
  // data stays with "غير متصل", else the card shows "غير متصل" (never fake zeros)
  // ============================================================
  // 🛒 صفحة "منتجاتنا وأسعارنا" العامة (/prices، من غير دخول): الـ QR اللي على كل فاتورة بيفتحها. الأسعار من
  // sales.priceList، ومفيش فيها أرصدة ولا تكاليف ولا عملاء. أرقام التواصل في company.contacts. address فاضي = مش بيظهر
  // The public "our products & prices" page (/prices, no login): the QR on every receipt opens it. Prices from
  // sales.priceList; no stock, costs or customers. Contact numbers in company.contacts. Empty address = hidden
  publicPrices: {
    url: "https://elsafwadashboard.vercel.app/prices",
    revalidateSeconds: 600,
    address: "", // عنوان المصنع - the factory address
    // المقاس اللي بيظهر تحت اسم كل منتج - the size shown under each product
    sizes: { "ربع كيلو": "250 جرام", "نص كيلو": "500 جرام", كيلو: "1 كيلو", "2 كيلو": "2 كيلو", "3 كيلو": "3 كيلو" } as Record<string, string>,
  },

  // 📞 أرقام التواصل (كارت "للتواصل والطلبات" في /prices): display = اللي بيتكتب، tel = رقم الاتصال الدولي،
  // waNumber = رقم wa.me (دولي من غير +)، call / whatsapp = الزراير اللي بتظهر للرقم ده. whatsappText = الرسالة اللي
  // بتتكتب لوحدها في واتساب
  // Contact numbers (the "للتواصل والطلبات" card on /prices): display = as shown, tel = international call number,
  // waNumber = the wa.me number (international, no +), call / whatsapp = which buttons this number shows. whatsappText =
  // the prefilled WhatsApp message
  company: {
    contacts: [
      { display: "0101 779 1711", tel: "+201017791711", waNumber: "201017791711", call: true, whatsapp: false },
      { display: "0100 971 4089", tel: "+201009714089", waNumber: "201009714089", call: true, whatsapp: true },
    ] as { display: string; tel: string; waNumber: string; call: boolean; whatsapp: boolean }[],
    whatsappText: "السلام عليكم، عايز أطلب من منتجات الصفوة",
  },

  // 💰 أسعار يدوية في صفحة /prices (مش من ERPNext). sacks = قسم "شكاير" تحت الباكتات: name، price (ج.م)، grade =
  // كلمة صغيرة تحت الاسم تفرق بين الأنواع (ناعم / خشن / مكمورة…، فاضية = مش بتظهر)، accent = لون الشكارة في الرسمة
  // Manual prices on /prices (not from ERPNext). sacks = the "شكاير" section under the packets: name, price (EGP),
  // grade = a small sub-label telling types apart (empty = hidden), accent = the sack color in the drawing
  prices: {
    // 🗂️ أقسام تاب «الأسعار» في إدارة المصنع بالترتيب. القسم من مجموعة الصنف في ERPNext (groups) واسمه (names = أول الاسم)، وأول قسم يطابق بيكسب،
    // واللي مش بيطابق حاجة = آخر قسم. الأدمن يقدر ينقل صنف من الصفحة نفسها - the control page's price categories in order: from the item's ERPNext group
    // (groups) and its name (names = how it starts); the first match wins and anything else goes to the last one. The admin can move an item from the page
    categories: [
      { id: "sacks", icon: "🛍️", label: "شكاير الفحم", groups: ["منتج تام"], names: ["شيكارة فحم", "شيكاره فحم", "فحم"] },
      { id: "wood", icon: "🪵", label: "الأخشاب", groups: ["خامات أخشاب"], names: [] },
      { id: "dars", icon: "⚫", label: "الدرس", groups: ["منتج تام"], names: ["ضرس", "درس", "شيكارة درس"] },
      { id: "packets", icon: "📦", label: "الباكتات", groups: ["منتج تام"], names: ["باكت", "كارتون", "كرتون"] },
      { id: "bags", icon: "🧂", label: "الأكياس الفرط", groups: ["منتج تام"], names: ["كيس"] },
      { id: "other", icon: "🗑️", label: "المحذوف مؤقتاً", groups: ["خامات فحم"], names: [] },
    ] as { id: string; icon: string; label: string; groups: string[]; names: string[] }[],
    // 🛒 منتجات /prices بالترتيب (كل واحد كارت لوحده). itemCode = كود الصنف في ERPNext (مش الاسم، فتغيير الاسم في
    // ERPNext مش بيبوظ حاجة)، name = الاسم على الصفحة، bags = عدد الأكياس في الباكت (الشريحة "📦 الباكت = …")، bag =
    // كلام الشريحة للكيس اللي لوحده بس (bags = 0)، السعر من versions تحت، image = صورة المقاس (المفتاح من data.stock.packaged). "3 كيلو" والشكاير زي ما هم
    // The /prices products in order (one card each). itemCode = the ERPNext item code (not the name, so renaming an item
    // in ERPNext breaks nothing), name = shown name, bags = bags per packet (the "📦 الباكت = …" chip), bag = the chip text
    // for a single bag only (bags = 0), the price comes from versions below, image = the size's picture (key from data.stock.packaged). "3 كيلو" and the sacks unchanged
    products: [
      { itemCode: "باكت ربع", name: "ربع", bags: 40, bag: "", image: "ربع كيلو" },
      { itemCode: "باكت صغير", name: "صغير", bags: 40, bag: "", image: "ربع كيلو" },
      { itemCode: "باكت نص", name: "نص", bags: 20, bag: "", image: "نص كيلو" },
      { itemCode: "باكت وسط", name: "وسط", bags: 20, bag: "", image: "نص كيلو" },
      { itemCode: "باكت 1 كيلو", name: "كيلو", bags: 10, bag: "", image: "كيلو" },
      { itemCode: "باكت كبير", name: "كبير", bags: 10, bag: "", image: "كيلو" },
      { itemCode: "باكت 2 كيلو", name: "2 كيلو", bags: 5, bag: "", image: "2 كيلو" },
      { itemCode: "باكت جامبو", name: "جامبو", bags: 5, bag: "", image: "2 كيلو" },
      // كيس لوحده (مش باكت): bags = 0 فالشريحة بتكتب bag بدل "📦 الباكت = …" - a single bag: the chip shows `bag` instead
      { itemCode: "كيس 3 كيلو جازوارينا", name: "3 كيلو", bags: 0, bag: "كيس 3 كيلو", image: "3 كيلو" },
      // 🧱 فحم مضغوط: chip = كلام الشريحة كامل (بدل "📦 الباكت = …")، photo = صورة مباشرة من public (لو مش موجودة = icon مكانها)
      // Compressed charcoal: chip = the whole chip text, photo = a direct public file (missing = the icon in its place)
      { itemCode: "كارتونة فحم مضغوط", name: "كرتونة فحم مضغوط", bags: 0, bag: "", chip: "📦 الكرتونة", image: "", photo: "/products/compressed-carton.webp", icon: "🧱" },
    ] as { itemCode: string; name: string; bags: number; bag: string; image: string; chip?: string; photo?: string; icon?: string }[],
    // 📉 الأسعار وسلّم الكمية: المصدر الوحيد لـ /prices ولتطبيق الفواتير (/rep والمصنع)، الشاشة وحساب السيرفر (lib/price-book.ts).
    // تغيير الأسعار الجاي = نسخة جديدة هنا بـ effectiveFrom بتاعها (بتوقيت القاهرة من 00:00)، والقديمة تفضل مكانها لحد ما اليوم ييجي.
    // قبل أول نسخة تطبيق الفواتير ماشي بأسعار ERPNext (sales.priceList).
    // tierGroups: from = من كام باكت، price = سعر الباكت (ج.م). العدد = مجموع باكتات المجموعة كلها في السلة / الفاتورة، وسعر الشريحة على
    // كلهم. short = الاسم القصير. fixed = أصناف سعرها ثابت من غير شرايح (كود الصنف ← السعر). صنف مش هنا = سعره من ERPNext
    // Prices and quantity tiers: the only source for /prices and the invoice app (/rep and the factory), on screen and on the
    // server (lib/price-book.ts). The next price change = a new version here with its own effectiveFrom (Cairo, from 00:00);
    // keep the old one until that day comes. Before the first version the invoice app uses the ERPNext prices.
    // tierGroups: from = starting at how many packets, price = per packet (EGP). The count is the whole group's packets in the
    // cart / invoice, and the tier's price applies to all of them. short = the short name. fixed = items with one price and no
    // tiers (item code → price). An item not listed here keeps its ERPNext price
    // ⚡ 2026-12-22: السلّم اتغير في نفس يوم السريان (7 شرايح) فالنسخة اتعدلت مكانها عشان يبقى فوري — الفواتير المتسجلة وطلبات
    // الأوردر اللي اتبعتت محتفظة بأسعارها - the ladder changed on its own effective day (7 tiers), so this version was edited in
    // place to apply at once; saved invoices and sent order requests keep their stored prices
    versions: [
      {
        effectiveFrom: "2026-12-22",
        tierGroups: [
          {
            id: "basic", name: "الباكت الأساسي", short: "الأساسي", itemCodes: ["باكت صغير", "باكت وسط", "باكت كبير", "باكت جامبو"],
            // 1-9 | 10-14 | 15-24 | 25-49 | 50-99 | 100-149 | 150+
            tiers: [{ from: 1, price: 530 }, { from: 10, price: 525 }, { from: 15, price: 520 }, { from: 25, price: 515 }, { from: 50, price: 510 }, { from: 100, price: 505 }, { from: 150, price: 495 }],
          },
          {
            id: "full", name: "الباكت الكامل", short: "الكامل", itemCodes: ["باكت ربع", "باكت نص", "باكت 1 كيلو", "باكت 2 كيلو"],
            tiers: [{ from: 1, price: 630 }, { from: 10, price: 625 }, { from: 15, price: 620 }, { from: 25, price: 615 }, { from: 50, price: 610 }, { from: 100, price: 605 }, { from: 150, price: 600 }],
          },
        ],
        fixed: { "كيس 3 كيلو جازوارينا": 140, "كارتونة فحم مضغوط": 500 },
      },
    ] as {
      effectiveFrom: string;
      tierGroups: { id: string; name: string; short: string; itemCodes: string[]; tiers: { from: number; price: number }[] }[];
      fixed: Record<string, number>;
    }[],
    // فاتورة اتعملت من غير نت قبل تغيير السعر ووصلت بعده: بتفضل بسعر يومها لو وصلت خلال كام ساعة (العميل معاه النسخة المطبوعة)
    // An invoice made offline before a price change and received after it keeps its own day's prices when it arrives within
    // this many hours (the customer already holds the printed copy)
    queuedInvoiceHours: 24,
    // أقسام /prices من فوق لتحت: title = العنوان (أيقونة + اسم)، itemCodes = المنتجات بالترتيب (من products فوق)،
    // withErp = يضيف في آخره اللي فاضل من قايمة أسعار ERPNext (كيس 3 كيلو). الشكاير قسم لوحدها تحت
    // The /prices sections top to bottom: title (icon + name), itemCodes = the products in order (from products above),
    // withErp = append what's left from the ERPNext price list (the 3 kg bag). Sacks are their own section below
    sections: [
      { title: "🔥 صغير · وسط · كبير · جامبو", itemCodes: ["باكت صغير", "باكت وسط", "باكت كبير", "باكت جامبو"], withErp: false },
      // note = كلام صغير بعد العنوان على نفس السطر (/prices وتطبيق المناديب) - small text after the title, same line
      { title: "📦 ربع · نص · كيلو · 2 كيلو", note: "(الوزن الفعلي)", itemCodes: ["باكت ربع", "باكت نص", "باكت 1 كيلو", "باكت 2 كيلو", "كيس 3 كيلو جازوارينا"], withErp: true },
      // publicOnly: true = على /prices بس، مش في أصناف تطبيق المناديب - /prices only, not among the rep app items
      { title: "🧱 فحم مضغوط", itemCodes: ["كارتونة فحم مضغوط"], withErp: false },
    ] as { title: string; note?: string; itemCodes: string[]; withErp: boolean; publicOnly?: boolean }[],
    sacks: [
      { name: "شكارة جازوارينا", price: 575, grade: "", accent: "#22C55E" },
      { name: "شكارة مانجو", price: 575, grade: "", accent: "#F5B800" },
      { name: "شكارة برتقال", price: 600, grade: "", accent: "#F97316" },
    ] as { name: string; price: number; grade: string; accent: string }[],
    // 🛒 طلبات العملاء من /prices (جدول order_requests في Neon، من غير ERPNext) - customer order requests from /prices (Neon only)
    orders: {
      perHour: 5, // أقصى طلبات من نفس الـ IP في الساعة - max requests per IP per hour
      refreshSeconds: 60, // شارة "🛎️ الطلبات" بتتحدث كل كام - how often the header badge refreshes
      otherLine: "مناطق أخرى", // منطقة مش في customers.areaRoutes - an area not in customers.areaRoutes
      // مناطق في خريطة العملاء مش بتظهر في فورم الطلب (غلطات كتابة أو مكان مش معروف). الشوارع بتتشال لوحدها
      // Areas of the customers map left out of the order form (typos or unclear places). Streets are left out automatically
      hiddenAreas: ["كقر الشوبك", "مسطر", "شبرة الخيمه", "الزقاززيق", "الامرية", "التفتيش", "العزبة", "العرب", "الصحافة", "الجبل", "العشرين", "صنيه 14", "كمال الشافعى", "مؤسسة الزكاة",
        "غير محدد", "المصنع", "حدائق", "المصرية"] as string[],
      // محافظة من غير منطقة معروفة ← خط، بس لو خط واحد عنده النسبة دي من عملائها، وعندنا فيها العدد ده على الأقل (غير كده = مناطق أخرى)
      // An unmapped area goes to a line by its governorate only when one line has this share of its customers, and we have at
      // least this many there (otherwise = other areas)
      governorateRule: { minShare: 0.8, minCustomers: 10 },
    },
  },

  sales: {
    cacheSeconds: 60, // البيانات بتتجاب من ERPNext مرة كل 60 ثانية بالكتير - fetch from ERPNext at most once per 60s
    monthlyTarget: 1000, // تارجت الشهر لكل مندوب بالباكت (تقدر تغيره لمندوب لوحده بـ target) - monthly target per rep (packets)
    // المديونية برّه: الرقم بيبقى أحمر لو فيه فاتورة مفتوحة أقدم من كده (بالأيام) - debt turns red past this many days
    debtWarningDays: 30,
    // 📋 كشف "مديونية المناديب" الورق اللي المديونيات اتطابقت عليه (آخر اليوم ده). الأسامي والمبالغ مش هنا: الريبو عام
    // The reps' paper debt sheet the debts were matched to (end of this day). Names and amounts are not here: the repo is public
    debtSheetDate: "2026-12-23",

    // 💰 العمولة: شهرية لكل مندوب (الـ 4 مناديب بس، مش المصنع) على إجمالي باكت الشهر (نفس رقم دايرة التارجت، والمرتجع
    // بيتخصم). سعر الشريحة اللي وصلها بيتطبق على كل باكت الشهر: العمولة = باكت الشهر × السعر. بتبدأ من startMonth (القاهرة)،
    // وقبلها 0. from = أول باكت في الشريحة، rate = ج.م للباكت
    // Commission: monthly per rep (the 4 reps only, never the factory) on the month's total packets (the target ring's
    // number; returns subtract). The reached tier's rate applies to every packet of the month: commission = packets × rate.
    // Starts at startMonth (Cairo); 0 before. from = the tier's first packet, rate = EGP per packet
    commission: {
      startMonth: "2027-01", // من 1 يناير 2027 - from 1 January 2027
      tiers: [
        { from: 0, rate: 7.5 },
        { from: 1000, rate: 8 },
        { from: 1250, rate: 8.5 },
        { from: 1500, rate: 9 },
        { from: 1750, rate: 9.5 },
        { from: 2000, rate: 10 },
        { from: 2250, rate: 10.5 },
        { from: 2500, rate: 11 },
        { from: 2750, rate: 11.5 },
        { from: 3000, rate: 12 },
      ] as { from: number; rate: number }[],
    },

    // المنتجات بالترتيب اللي بتظهر بيه: label = الاسم القصير على الشاشة، stockName = اسمه في erp.stock.packaged فوق
    // (أكواد الأصناف بتتاخد من هناك، فلو صنف جديد اتضاف للمخازن بيتحسب هنا لوحده)
    // Products in display order: label = short name on screen, stockName = its name in erp.stock.packaged (item codes come from there)
    products: [
      { label: "ربع", stockName: "ربع كيلو" },
      { label: "نص", stockName: "نص كيلو" },
      { label: "كيلو", stockName: "كيلو" },
      { label: "2 كيلو", stockName: "2 كيلو" },
      { label: "3 كيلو", stockName: "3 كيلو" },
      // 🧱 كرتونة الفحم المضغوط: الكرتونة = باكت واحد، زي شيت الإكسيل (المصنع والمناديب، وكل الشهور)
      // The compressed-charcoal carton: 1 carton = 1 packet, as in the Excel sheet (factory and reps, every month)
      { label: "مضغوط", stockName: "فحم مضغوط" },
    ] as { label: string; stockName: string }[],

    // الكراتين (الصف التاني في كارت المندوب): عدد الكراتين بوحدة الصنف نفسه (مش متحولة لباكت)
    // الكود بيتاخد من النوع "كامل" في erp.stock.packaged[stockName]. الكراتين دي متحسبة في إجمالي الباكت زي ما هي
    // Cartons (second chip row on a rep card): count in the item's own unit (not converted). The item code comes from
    // the "كامل" variant of erp.stock.packaged[stockName]; they still count in the packet total as before
    cartons: [
      { label: "ربع", stockName: "ربع كيلو" }, // باكت ربع
      { label: "نص", stockName: "نص كيلو" }, // باكت نص
      { label: "كيلو", stockName: "كيلو" }, // باكت 1 كيلو
      { label: "2 كيلو", stockName: "2 كيلو" }, // باكت 2 كيلو
    ] as { label: string; stockName: string }[],

    // كام باكت في الوحدة لصنف معين (لو مش مكتوب = 1). ERPNext مفيهوش تحويل من كرتونة لباكت،
    // فـ"باكت 1 كيلو" و"باكت 2 كيلو" بيتحسبوا باكت واحد زي صفحة المخازن. مثال: "باكت 1 كيلو": 10
    // المفتاح = كود الصنف الجديد (= اسمه في ERPNext، lib/item-identity.ts) - the key = the new item code (= its ERPNext name)
    // Packets per stock unit for an item (missing = 1). ERPNext has no carton -> packet conversion, so cartons count as 1
    packetsPerUnit: {} as Record<string, number>,

    // المناديب: كل مندوب بالعربية بتاعته. الفاتورة بتتحسب للمندوب حسب مخزن العربية اللي اتباع منه
    // (warehouse في سطور الفاتورة)، لأن Sales Person في الفواتير مش متسجل بانتظام
    // name = اسمه على الشاشة، van = اسم العربية، warehouse = اسم المخزن بالظبط زي ERPNext، target = تارجت مختلف (اختياري)
    // Reps: an invoice counts for the rep whose van warehouse it was sold from (Sales Person is not filled reliably)
    // تطبيق "فواتير مصنع الصفوة" (/rep) كمان بيستخدم: id = مفتاح المندوب في REP_PINS (Vercel)، salesPerson = اسم Sales Person
    // في ERPNext (فاضي = من غير Sales Team، الفاتورة بتتحسب له بمخزن العربية زي الداشبورد)، allowDiscount = يقدر يعمل خصم،
    // modeOfPayment = خزنة المندوب في ERPNext (Mode of Payment) اللي المدفوع بيدخلها (فاضي = repApp.modeOfPayment)،
    // cashAccount = حساب بعينه بدل حساب طريقة الدفع (فاضي = الحساب الافتراضي لطريقة الدفع في الشركة)
    // The "فواتير مصنع الصفوة" app (/rep) also uses: id = the rep's key in REP_PINS (Vercel), salesPerson = the ERPNext
    // Sales Person (empty = no Sales Team; the invoice still counts for him by the van warehouse, like the dashboard),
    // discount = { enabled: false } يقفل الخصم للمندوب ده بس (اختياري). مفيش حد للمبلغ - turns discounts off for this rep only; there is no amount limit
    // modeOfPayment = the rep's cash box Mode of Payment for the paid part (empty =
    // repApp.modeOfPayment), cashAccount = a specific account instead (empty = the Mode of Payment's company account)
    reps: [
      { id: "ibrahim", name: "ابراهيم وصفى", employee: "إبراهيم محمد وصفى", van: "سوزوكي 4", warehouse: "مخزن سوزوكي 4 - AC", salesPerson: "إبراهيم وصفى", modeOfPayment: "خزنة ابراهيم وصفى", cashAccount: "" },
      { id: "karim", name: "كريم عوض", employee: "كريم مدحت عوض", van: "سوزوكي 2", warehouse: "مخزن سوزوكي 2 - AC", salesPerson: "", modeOfPayment: "خزنة كريم عوض", cashAccount: "" },
      // "خزنة اسلام عوض" في ERPNext حسابها "1118 - خزنة مصطفى الصافورى - AC" (خزنته، اتأكد 2026-12-23). قبل كده كان فاضي
      // والنقدي بتاعه كان بيروح الخزينة الرئيسية بالغلط - its account is 1118 (his box, confirmed 2026-12-23); empty before,
      // so his cash went to the main treasury by mistake
      { id: "islam", name: "اسلام عوض", employee: "اسلام محمد عوض", van: "سوزوكي 3", warehouse: "مخزن سوزوكي 3 - AC", salesPerson: "", modeOfPayment: "خزنة اسلام عوض", cashAccount: "" },
      { id: "mostafa", name: "مصطفى اليمنى", employee: "مصطفى خالد اليمني", van: "سوزوكي 1", warehouse: "مخزن سوزوكي 1 - AC", salesPerson: "", modeOfPayment: "خزنة مصطفي اليمني", cashAccount: "" },
      // employee = كود الموظف في ERPNext (Employee ID) للحضور: العربية بتتحرك على صفحة العملاء والمناديب لما يبصم
    // employee = the ERPNext Employee ID for attendance: the van animates on the customers / reps pages once he punches
      // ➕ اللي اتضافوا من «المستخدمين» - added from the users tab
      ...EXTRA_REPS.map((r) => ({ id: r.id, name: r.name, employee: r.employee || undefined, van: r.van, warehouse: r.warehouse, salesPerson: "", modeOfPayment: r.modeOfPayment || `خزنة ${r.name}`, cashAccount: "" })),
    // تارجت شهر معين لمندوب: monthTargets: { "2026-10": 1200 } - a month-specific target for a rep
    ] as {
      id: string;
      name: string;
      employee?: string;
      van: string;
      warehouse: string;
      target?: number;
      monthTargets?: Record<string, number>;
      salesPerson?: string;
      modeOfPayment?: string;
      discount?: { enabled?: boolean; maxPercent?: number; maxAmount?: number };
      cashAccount?: string;
    }[],

    // ===== 🏭 المصنع (بيع مباشر) في تطبيق الفواتير: الكارت الخامس في شاشة الدخول =====
    // نفس الفاتورة بالظبط، بس من مخزن المصنع (vanLoading.defaultSource) ولكل العملاء والموزعين. مش جوه reps عشان
    // ميدخلش في أرقام / تارجت / ترتيب أي مندوب. الرقم السري في REP_PINS بالمفتاح "factory" (أو "المصنع").
    // ERPNext مفيهوش Sales Person "المصنع"، فـ salesPerson فاضي والفاتورة بتتعرف بمخزن المصنع (زي المناديب بعربياتهم)
    // The factory (direct sales) in the invoice app: the 5th login card. The same invoice, but from the factory warehouse
    // and for every customer and distributor. Not inside reps, so it never counts in a rep's numbers / target / ranking.
    // Its PIN: REP_PINS key "factory" (or "المصنع"). ERPNext has no "المصنع" Sales Person, so salesPerson is empty and
    // the invoice is told apart by the factory warehouse (as the reps are by their vans)
    factory: {
      id: "factory",
      name: "المصنع",
      subtitle: "بيع مباشر من المصنع",
      van: "بيع مباشر", // مكان "العربية" في الفاتورة والطلبات - in place of the van on receipts and requests
      warehouse: "مخزن منتج تام - تعبئة - AC",
      target: 0, // مفيش تارجت - no target
      salesPerson: "",
      // 💵 خزنة المصنع لوحده، زي خزنة أي مندوب: حسابها cashAccount (تحت 1100 - النقدية، نوع Cash)، والتوريد منها للخزينة الرئيسية
      // من صفحة الخزنة الرئيسية (sellUsers بس). ERPNext لازم فيه Mode of Payment بالاسم ده: لحد ما يتعمل النقدي مقفول، وبعده بيشتغل لوحده
      // The factory's own cash box, like any rep's: its account = cashAccount (under 1100, type Cash), deposited into the main
      // treasury from the main treasury page (sellUsers only). ERPNext needs a Mode of Payment with this name: until then cash is
      // refused, and once it exists cash works by itself
      modeOfPayment: "خزنة المصنع",
      cashAccount: "1121 - خزنة المصنع - AC",
      customerGroup: "عملاء مصنع الانتاج", // مجموعة العميل الجديد من تطبيق المصنع - the Customer Group of a customer added from the factory's app
      // 🛍️ شكاير الفحم: كل صنف شغال في المجموعة دي وحدته «شيكارة …» (بيتقرا من ERPNext، أي صنف جديد بيظهر لوحده)، بيتباع من
      // مخازن الشكاير (الأول = الافتراضي) بمركز التكلفة والفرع بتوع مصنع الإنتاج. askPrice = سعر القايمة مش سعر الشيكارة، فالسعر
      // بيتكتب. fixedPrice = مينفعش سعره يتغيّر من التطبيق
      // Charcoal sacks: every enabled item in this group sold in «شيكارة …» units (read from ERPNext, a new item shows by itself),
      // sold from the sack warehouses (the first = default) with the production factory's cost center and branch. askPrice = the
      // list price isn't per sack, so the price is typed; fixedPrice = its price can't be changed in the app
      sacks: {
        itemGroup: "منتج تام",
        uomPrefix: "شيكارة",
        warehouses: [{ id: "مخزن منتج تام - انتاج", label: "مخزن الإنتاج" }],
        costCenter: "تسويقية - انتاج - AC",
        branch: "مصنع الانتاج",
        quickQty: [5, 10, 50],
        askPrice: ["شيكارة درس"],
        fixedPrice: [],
        // 🦷 الدرس اتقسم لصنفين: القديم بيختفي من الأبلكيشن لما رصيده يبقى صفر، والتقسيم من «المخزن والإنتاج» (نفس المخزن ونفس الوحدة)
        // The old درس became two items: it leaves the app once its stock is zero; splitting it is done from "stock and production"
        split: { from: "شيكارة درس", into: ["ضرس ناعم", "ضرس خشن"], warehouse: "مخزن منتج تام - انتاج" },
      },
      // 🔒 أبلكيشن البيع (الكارت والصفحة) وتطبيق المصنع نفسه: دول بس، والسيرفر بيرفض أي حد تاني - the sales app (tile and page) and the
      // factory's own app: only these dashboard users; the server refuses anyone else
      sellUsers: ["ziyad", "moaaz", "hamada", "youssef"],
      // 🏪 قطاعي: مصدر بيع تاني في تطبيق المصنع بمخزنه (اللي بيتباع منه كمان من ERPNext على طول)، وبنفس أسعار المصنع. items = الأصناف اللي بتتباع
      // منه بس، بالترتيب، وأي حاجة تانية مستخبية: code = كود ERPNext، label = الاسم على الشاشة. الصنف اللي لسه متعملش في ERPNext بيظهر مقفول ويشتغل
      // لوحده أول ما يتعمل بنفس الكود. bags = باكتات بتتباع بالكيس (الكيس وحدة معاملها 1 ÷ العدد): مفيش منها في items دلوقتي
      // Retail: a second source in the factory's app with its own warehouse (people also sell from it straight in ERPNext), at the factory's own prices.
      // items = the only items sold from it, in order; everything else is hidden: code = the ERPNext code, label = the shown name. An item ERPNext doesn't
      // have yet shows locked and starts working by itself once created with that code. bags = packets sold by the bag (a unit worth 1 ÷ that number):
      // none of them is in items now
      retail: {
        warehouse: "مخزن قطاعى - انتاج - AC",
        items: [
          { code: "شيكارة فحم برتقال خشن", label: "فحم برتقال خشن", kind: "sack" },
          { code: "شيكارة فحم مانجة خشن", label: "فحم مانجا خشن", kind: "sack" },
          { code: "شيكارة فحم جازوارينا خشن", label: "فحم جازوارينا خشن", kind: "sack" }, // البلدي = جازوارينا خشن (نفس الرصيد في المخزن) - بلدي = the coarse جازوارينا (the same stock)
          { code: "كيس ربع", label: "كيس ربع", kind: "bag", image: "ربع كيلو" }, // image = المفتاح من data.stock.packaged - the key in data.stock.packaged
          { code: "كيس نص", label: "كيس نص", kind: "bag", image: "نص كيلو" },
          { code: "كيس كيلو", label: "كيس كيلو", kind: "bag", image: "كيلو" },
          { code: "كيس 2 كيلو", label: "كيس 2 كيلو", kind: "bag", image: "2 كيلو" },
          { code: "كيس 3 كيلو جازوارينا", label: "كيس 3 كيلو", kind: "bag", image: "3 كيلو" },
        ],
        bagUom: "كيس",
        bags: {
          "باكت صغير": 40, "باكت ربع": 40,
          "باكت وسط": 20, "باكت نص": 20,
          "باكت كبير": 10, "باكت 1 كيلو": 10,
          "باكت جامبو": 5, "باكت 2 كيلو": 5,
        },
        quickPackets: [1, 5, 10],
        quickBags: [1, 5, 10],
        // 🪵 الخشب: كل أصناف المجموعة دي اللي اسمها بيبدأ بـ prefix ورصيدها بالطن. بيتباع بالوزن لو ليه سعر كيلو أو طن: الرئيسي من مخزن الخامات ده،
        // والقطاعي بعد ما يتعبى منه - wood: this group's items named with the prefix, stocked in طن. Sold by weight once it has a kilo or ton price: main sells
        // from this raw store, retail after being filled from it
        wood: { itemGroup: "خامات أخشاب", prefix: "خشب ", from: "مخزن خامات - انتاج - AC" },
        // ⚖️ وحدات البيع بالوزن (أسماءها في ERPNext)، في القطاعي والرئيسي. السعر لكل وحدة من «الأسعار»، وأي سعر أقدم من pricesFrom مش محسوب (أسعار
        // الخشب القديمة في ERPNext بالطن مش مظبوطة، زي 15 ج للبرتقال) - the by-weight units (their ERPNext names), in retail and main. Each unit's price
        // comes from the prices tab; rows older than pricesFrom don't count (ERPNext's old wood prices per طن are wrong, e.g. 15 for برتقال)
        units: { kg: "كيلو جرام", ton: "طن" },
        pricesFrom: "2026-12-29",
      },
    } as {
      id: string;
      name: string;
      customerGroup: string;
      sacks: { itemGroup: string; uomPrefix: string; warehouses: { id: string; label: string }[]; costCenter: string; branch: string; quickQty: number[]; askPrice: string[]; fixedPrice: string[]; split: { from: string; into: string[]; warehouse: string } };
      sellUsers: string[];
      retail: { warehouse: string; items: { code: string; label: string; kind: "sack" | "bag"; image?: string }[]; bagUom: string; bags: Record<string, number>; quickPackets: number[]; quickBags: number[]; wood: { itemGroup: string; prefix: string; from: string }; units: { kg: string; ton: string }; pricesFrom: string };
      subtitle: string;
      van: string;
      warehouse: string;
      target: number;
      employee?: string;
      monthTargets?: Record<string, number>;
      salesPerson?: string;
      modeOfPayment?: string;
      discount?: { enabled?: boolean; maxPercent?: number; maxAmount?: number };
      cashAccount?: string;
    },

    // ===== 🚚 تحميل العربيات: Stock Entry (Material Transfer) من المخزن لعربية المندوب (أو العكس للتفريغ) =====
    // المندوب بيبعت طلب من التطبيق (Neon بس، ERPNext مبيتلمسش)، والداشبورد بيعتمد = Stock Entry جديد + submit. عمره ما
    // بيلغي / يعدّل / يمسح Stock Entry: الغلط بيتصلح بحركة عكسية (تفريغ). المخزن = نفس الاسم في ERPNext بالظبط
    // Van loading: the rep sends a request from the app (Neon only, ERPNext untouched); the dashboard approves = a NEW
    // submitted Stock Entry. Never cancels / edits / deletes a Stock Entry: a mistake is fixed by a reverse transfer
    vanLoading: {
      defaultSource: "مخزن منتج تام - تعبئة - AC", // المخزن الافتراضي (اللي التحميل بيطلع منه) - the default source
      // المخازن اللي ينفع التحميل يطلع منها / التفريغ يرجعلها - warehouses a load may come from / an unload may go to
      sources: ["مخزن منتج تام - تعبئة - AC", "مخزن منتج تام - انتاج", "مخزن قطاعى - انتاج - AC"] as string[],
      stockEntryType: "Material Transfer",
      bellFrom: "2026-12-29", // 🔔 اللي ما فتحش الجرس قبل كده: التحميلات الجديدة من اليوم ده - who never opened the bell: loads from this day on are new
      alertEveryMinutes: 2, // صوت كل دقيقتين طول ما فيه طلب مستني - a chime every 2 min while a request waits
      historyDays: 14, // السجل (المعتمد / المرفوض) آخر 14 يوم - the history (approved / rejected): last 14 days
    },

    // ===== تطبيق "📱 فواتير مصنع الصفوة" (/rep): المندوب بيعمل فاتورة بيع من الموبايل ويطبعها على طابعة حرارية =====
    // الدخول: المندوب + رقم سري 4 أرقام من REP_PINS (JSON في Vercel: {"karim":"1234",...})، والكتابة في ERPNext بيوزر
    // لوحده SALES_API_KEY / SALES_API_SECRET (Sales User + Accounts User + Stock User). الفاتورة: set_warehouse = عربية
    // المندوب، update_stock = 1، السعر من prices.versions حسب التاريخ والكمية، وإلا priceList (السيرفر بيحسبه، مش الموبايل)، والمدفوع = Payment Entry على الفاتورة
    // The rep app: login = rep + a 4-digit PIN from REP_PINS (JSON in Vercel); writes use a dedicated ERPNext user
    // (SALES_API_KEY / SALES_API_SECRET). Invoice: set_warehouse = the rep's van, update_stock = 1, rates from prices.versions by date and quantity, else priceList
    // (computed on the server, never trusted from the phone); the paid part = a Payment Entry against the invoice
    repAppUrl: "https://elsafwadashboard.vercel.app/rep",
    priceList: "Standard Selling", // قايمة الأسعار في ERPNext بالظبط - the ERPNext Price List, spelled exactly
    repApp: {
      company: "ALSafwa Coal", // الشركة في ERPNext - the ERPNext company
      companyName: "مصنع الصفوة للفحم", // الاسم على الفاتورة المطبوعة - the name on the printed receipt
      // طريقة الدفع للكاش لو المندوب ملوش خزنة ("Cash" متقفلة في ERPNext، فالخزينة = نفس حساب 1110)
      // The cash Mode of Payment for a rep without his own cash box ("Cash" is disabled in ERPNext; الخزينة = account 1110)
      modeOfPayment: "الخزينة",
      // 🔒 الخزينة الرئيسية: مفيش أي حاجة في التطبيقات بتكتب عليها، غير «⬆️ توريد للخزنة الرئيسية» من خزنة مندوب (من
      // users.treasurers بس). القفل في lib/erp.ts على كل الطلبات بأي يوزر
      // The main treasury: no app flow writes to it, except «⬆️ توريد للخزنة الرئيسية» from a rep's box (users.treasurers
      // only). Enforced in lib/erp.ts on every request, whatever the ERPNext user
      mainTreasuryAccount: "1110 - الخزينة - AC",
      // 📥 فودافون كاش / انستاباي اللي المناديب بيستلموه بيدخل «تحت التأكيد - <المحفظة>» الأول (نفس أب المحفظة في دليل الحسابات)،
      // وبعد ما الإدارة تأكد (users.treasurers) بيتحول للمحفظة نفسها. رقم المحفظة ← حساب تحت التأكيد
      // Vodafone Cash / InstaPay received by reps goes into «تحت التأكيد - <wallet>» first (same parent as the wallet), and
      // moves to the wallet itself once confirmed (users.treasurers). Wallet account number → its holding account
      walletHolding: {
        "1111": "تحت التأكيد - كاش حمادة شاهين - AC",
        "1112": "تحت التأكيد - كاش الحاج اشرف - AC",
        "1113": "تحت التأكيد - كاش كريم عوض - AC",
        "1119": "تحت التأكيد - كاش زياد عوض - AC",
        "1120": "تحت التأكيد - كاش يوسف عاطف - AC",
        "1122": "تحت التأكيد - كاش مصطفى اليمني - AC",
        "1123": "تحت التأكيد - كاش إسلام عوض - AC",
        "1206": "تحت التأكيد - الاهلي بلاتنيوم - AC",
        "1202": "تحت التأكيد - انستاباي الحاج أشرف — العائد اليومي - AC", // انستاباي تطبيق المناديب (instapayAccount) - the rep app's InstaPay
      } as Record<string, string>,
      // 💼 بداية الخزنة: من اليوم ده الخزنة بدأت من صفر (اللي كان فيها قبله اتنقل للتسوية، tasweya تحت). كان 2026-12-07
      // (أول نقدي من التطبيق، ACC-PAY-2026-11813)
      // The box's start: from this day the box starts at zero (what was in it before moved to the تسوية, tasweya below).
      // Was 2026-12-07 (the first app cash, ACC-PAY-2026-11813)
      treasuryStart: "2026-12-22", // 🧾 الخزنة بدأت من صفر يوم ده (اللي قبله في التسوية) - the box starts from zero this day (what came before is in the تسوية)
      // 🧾 التسوية: خزن المناديب بدأت من صفر يوم start (الثلاثاء 22/12/2026). اللي كان في الخزنة قبلها، وأي فلوس بعدها مش
      // من فاتورة تطبيق ولا تحصيل (دفعة من غير فاتورة، تسوية يدوي، فلوس قبل النظام)، بتتنقل لحساب "تسوية خزنة - <المندوب>"
      // (نفس مجموعة خزن المناديب) بقيد يومية. الخزنة فيها بس: نقدي فواتير التطبيق + التحصيل النقدي − التوريد − الصرف.
      // من شاشة التسوية (users.treasurers بس): «⬆️ توريد للخزنة الرئيسية» أو «↩️ رجّعه لخزنة المندوب»
      // The reps' boxes start from zero on start (Tue 22/12/2026). What was in a box before it, and any later money that is
      // not from an app invoice or a collection (a payment with no invoice, a manual adjustment, pre-system money), moves to
      // "تسوية خزنة - <rep>" (same group as the boxes) with a Journal Entry. A box holds only: app invoice cash + cash
      // collections − deposits. From the تسوية screen (users.treasurers only): deposit to the main treasury or
      // return to the rep's box
      tasweya: {
        start: "2026-12-22",
        parent: "1100 - النقدية - AC",
        accounts: {
          karim: "تسوية خزنة - كريم عوض - AC",
          mostafa: "تسوية خزنة - مصطفى اليمنى - AC",
          ibrahim: "تسوية خزنة - ابراهيم وصفى - AC",
          islam: "تسوية خزنة - اسلام عوض - AC",
        } as Record<string, string>,
      },
      // ✏️ تعديل فاتورة من التطبيق من غير موافقة: المندوب يعدّل فواتيره لحد كام يوم بعد تاريخ الفاتورة (0 = النهارده بس).
      // الدخول الرئيسي بيعدّل أي فاتورة. الخصم بيتسجل قيد على الحساب ده (Expense) - a rep edits his own invoices up to N days
      // after the invoice date (0 = today only); the main login edits any invoice. Discount JEs go to this account
      editDays: 3,
      // 🗑️ المندوب يحذف فاتورته لوحده لحد كام ساعة من عملها (بعدها طلب حذف للإدارة) - a rep deletes their own invoice up to N hours after making it
      deleteHours: 48,
      discountAccount: "5244 - خصم مسموح به - AC",
      // أصناف التطبيق = prices.products بأقسامها (prices.sections) — مفيش شكاير - the app items = prices.products by section; no sacks
      // طرق الدفع: كاش = خزنة المندوب، فودافون كاش = محافظ الكاش (wallets.accounts اللي kind "cash")، انستاباي = حسابات
      // البنك (kind "bank"). كل محفظة / حساب بيتربط بالـ Mode of Payment اللي حسابه الافتراضي في الشركة هو نفس الحساب
      // Payment methods: cash = the rep's cash box, Vodafone Cash = the cash wallets (wallets.accounts kind "cash"),
      // InstaPay = the bank accounts (kind "bank"); each is linked to the Mode of Payment whose company default account is it
      customerGroup: "", // مجموعة العميل الجديد لو نوعه ملوش مجموعة تحت (فاضي = الافتراضي) - fallback group (empty = default)
      territory: "", // المنطقة لو المكتوبة مش Territory في ERPNext (فاضي = من غير) - fallback territory (empty = none)
      // نوع العميل الجديد = جملة / قطاعي بس (زي الداشبورد) ← Customer Group (leaf): مجموعة بنفس الاسم لو موجودة، وإلا اللي
      // متربوطة بيه في customers.segmentRule.groups. المنطقة = Territory (الموجودة بعد التوحيد، أو جديدة leaf لما العميل يتحفظ)،
      // والعنوان = Address مربوط بالعميل (address_line1 = التفاصيل، city = المنطقة، address_line2 = لينك GPS)
      // The new customer type = wholesale / retail only (like the dashboard) → a leaf Customer Group: one with that exact
      // name if it exists, else the one mapped in customers.segmentRule.groups. The area = a Territory (the existing one,
      // normalized, or a new leaf created when the customer is saved); the address = an Address linked to the customer
      // 🏦 انستاباي: حساب واحد بس (رقم الحساب من wallets.accounts) — «انستاباي» في التطبيق بيروح عليه على طول من غير اختيار
      // InstaPay: ONE account only (its number from wallets.accounts) — "انستاباي" in the app goes straight to it, no picker
      instapayAccount: "1202", // انستاباي الحاج أشرف — العائد اليومي (الأهلي العائد اليومي)
      country: "Egypt", // الدولة في العنوان (لازم في ERPNext) - the address country (required by ERPNext)
      // 🍏 الآيفون: Safari / Chrome مفيهمش Web Bluetooth، فالطباعة من متصفح Bluefy. {url} = رابط التطبيق (/rep)
      // iPhone: Safari / Chrome have no Web Bluetooth, so printing goes through the Bluefy browser. {url} = the app link (/rep)
      bluefy: {
        appStore: "https://apps.apple.com/app/id1492822055",
        openLink: "bluefy://open?url={url}", // لو الرابط ده مافتحش Bluefy غيّر الشكل هنا - if this doesn't open Bluefy, change the format here
      },
      sessionDays: 30, // الدخول بيفضل 30 يوم - the login lasts 30 days
      // مركز التكلفة والفرع (Accounting Dimensions اللي ERPNext بقى طالبها) على الفاتورة والدفعة - زي فواتير عربيات
      // المناديب اللي بتتعمل في ERPNext بإيدك. لو اتغيروا في ERPNext غيّرهم هنا
      // Cost Center and Branch (dimensions ERPNext now requires) on the invoice and the payment, as on the van invoices
      // made by hand in ERPNext. Change here if they change in ERPNext
      costCenter: "تسويقية - تعبئة - AC",
      branch: "مصنع التعبئة",
      // فواتير تجربة متتبعتش لـ ERPNext أبدا (لو لسه في طابور موبايل): المندوب + العميل + الإجمالي + اتعملت قبل التاريخ ده
      // Test invoices never sent to ERPNext (if still in a phone's queue): rep + customer + total + made before this time
      blockedTestInvoices: [{ rep: "كريم عوض", customer: "احمد و محمد", total: 1060, madeBefore: "2026-12-07T00:00:00+02:00" }],
      duplicateMinutes: 2, // نفس المندوب + العميل + الأصناف + الإجمالي خلال دقيقتين = "متأكد؟" - same invoice within 2 min = confirm
      quickQty: [5, 10, 20], // أزرار الكمية السريعة - quick quantity buttons
      recentCustomers: 15, // عملاء المندوب الأخيرين فوق القايمة - the rep's recent customers on top
      cacheMinutes: 5, // العملاء والأسعار بيتجابوا مرة كل 5 دقايق بالكتير - customers and prices at most every 5 min
      thanks: "شكراً لتعاملكم",
      // ===== الخصم في تطبيق المناديب =====
      // enabled = المندوب يقدر يعمل خصم. مفيش حد للخصم: أي مبلغ أو نسبة لحد إجمالي الفاتورة بعد أسعار الشرايح (الإجمالي
      // ميبقاش بالسالب). الخصم بيتسجل على الفاتورة في ERPNext كخصم إضافي على Grand Total، والسبب في remarks
      // Rep app discount: enabled = the rep may discount. No limit: any amount or % up to the invoice total after the tier
      // prices (never below 0). Recorded in ERPNext as an additional discount on the Grand Total, the reason in remarks
      discount: {
        enabled: true,
        reasons: ["عميل جديد", "كمية كبيرة", "عرض", "أخرى"], // أزرار سبب الخصم - the reason chips
      },
    },

    // الموزعين: سحب كل موزع = فواتير البيع بتاعته (Customer). customer = الـ ID بتاع العميل في ERPNext بالظبط
    // الترتيب من اليمين: featured = العمود الأول (الكارت الكبير بطول الصفحة)، fullHeight = عمود لوحده بطول الصفحة،
    // والباقي في العمود الأخير فوق بعض. لو customer فاضي الكارت بيكتب "مش مربوط"
    // Distributors: what each one took = their Sales Invoices. customer = the exact ERPNext Customer ID.
    // Columns right to left: featured (biggest, full height), fullHeight cards, then the rest stacked in the last column
    distributors: [
      { name: "عمرو خاطر", customer: "عمرو خاطر", featured: true }, // العمود 1 - column 1
      { name: "محمد عادل حمزه", customer: "محمد عادل حمزة", fullHeight: true }, // العمود 2 - column 2
      { name: "اسامه شبرا", customer: "اسامه شبرا" }, // العمود 3 فوق - column 3 top
      // فيه كمان عميل "حماده العزباوي تعبئة" - لو عايز تجمعهم قولّي - there is also a "حماده العزباوي تعبئة" customer
      { name: "حماده العزباوى", customer: "حماده العزباوي" }, // العمود 3 تحت - column 3 bottom
    ] as { name: string; customer: string; featured?: boolean; fullHeight?: boolean }[],
  },

  // ============================================================
  // الجزء الأول: البيانات (الأرقام اللي بتظهر على الشاشة)
  // Part 1: DATA (the numbers shown on the screen)
  // ============================================================

  data: {
    // رصيد الخزنة - الباقي في الخزنة والوارد والمنصرف النهارده
    // Treasury balance - money in treasury plus today's incoming / outgoing
    // تغيير اليوم = الوارد − المنصرف (بيتحسب لوحده) - today's change = incoming − outgoing (calculated)
    treasury: {
      balance: 460607, // الرصيد الحالي بالجنيه - current balance in EGP
      incomingToday: 156729, // الوارد النهارده بالجنيه - money in today (EGP)
      outgoingToday: 12300, // المنصرف النهارده بالجنيه - money out today (EGP)
    },

    // الأفران - حالة كل فرن (بتُستخدم بس لو erp.kilns يدوي أو ERPNext مش بيرد)
    // Kilns - status of each kiln (used only when erp.kilns is manual or ERPNext is unreachable)
    kilns: [
      // الشكل ده يحدد حالة كل فرن - this defines each kiln's status
      // الحالات الممكنة: "working" (شغالة), "maintenance" (صيانة), "stopped" (متوقفة)
      // Possible statuses: "working", "maintenance", "stopped"
      { name: "فرن 1", status: "working" as const },
      { name: "فرن 2", status: "working" as const },
      { name: "فرن 3", status: "maintenance" as const },
      { name: "فرن 4", status: "maintenance" as const },
      { name: "فرن 5", status: "working" as const },
      { name: "فرن 6", status: "stopped" as const },
    ] as ConfigKiln[],

    // ============================================================
    // رصيد المخازن (الصفحة 2) - المنتجات المعبأة والشكاير والمواد الخام (الخشب ومواد التعبئة)
    // Stock (page 2) - packaged products, sacks and raw materials (wood + packaging)
    // كل الإجماليات بتتحسب لوحدها - every total is calculated automatically
    // الحد الأدنى لكل رقم في ملف config/stock-min.ts - every minimum is in config/stock-min.ts
    // ============================================================
    stock: {
      // المنتجات المعبأة - كل منتج متقسم أنواع (variants)، تقدر تزود نوع جديد بسطر جديد
      // Packaged products - each product has types (variants); add a type by adding a line
      packaged: [
        {
          // name = المفتاح (erp.stock.packaged وstock-min وprices.image بيستخدموه، متغيرهوش). title = اسم الكارت على الشاشة،
          // وأسامي النوعين تحته بتيجي من كود الصنف (prices.products): عادي = صغير، كامل = ربع
          // name = the key (erp.stock.packaged, stock-min and prices.image use it; don't change it). title = the card name on
          // screen; the two column names come from the item codes (prices.products)
          name: "ربع كيلو",
          title: "صغير وربع",
          unit: "باكت", // وحدة القياس - unit
          image: "/products/quarter.png", // مسار الصورة (لو مش موجودة بتظهر أيقونة) - image path (icon shown if missing)
          variants: [
            // label = اسم النوع، quantity = الكمية - type name, quantity
            { label: "عادي", quantity: 2007 },
            { label: "كامل", quantity: 500 },
          ] as ConfigVariant[],
        },
        {
          name: "نص كيلو",
          title: "وسط ونص",
          unit: "باكت",
          image: "/products/half.png",
          variants: [
            { label: "عادي", quantity: 2474 },
            { label: "كامل", quantity: 600 },
          ] as ConfigVariant[],
        },
        {
          name: "كيلو",
          title: "كبير وكيلو",
          unit: "باكت",
          image: "/products/kilo.png",
          variants: [
            { label: "عادي", quantity: 716 },
            { label: "كامل", quantity: 200 },
          ] as ConfigVariant[],
        },
        {
          name: "2 كيلو",
          title: "جامبو و2\u00a0كيلو", // \u00a0 = مسافة مبتتكسرش في سطرين - a non-breaking space
          unit: "باكت",
          image: "/products/2kg.png",
          variants: [
            { label: "عادي", quantity: 677 },
            { label: "كامل", quantity: 150 },
          ] as ConfigVariant[],
        },
        {
          name: "3 كيلو",
          title: "3\u00a0كيلو",
          unit: "باكت",
          image: "/products/3kg.png",
          variants: [
            // نوع واحد بس - one type only
            { label: "عادي", quantity: 573 },
          ] as ConfigVariant[],
        },
        {
          // وحدته كرتونة، فمش داخل في أي إجمالي بالباكت - its unit is a carton, so no packet total includes it
          name: "فحم مضغوط",
          unit: "كرتونة",
          image: "/products/compressed-carton.webp",
          variants: [{ label: "كرتونة", quantity: 0 }] as ConfigVariant[],
        },
      ] as ConfigPackagedProduct[],

      // المواد الخام - الأخشاب ومواد التعبئة (بيظهروا بنفس اللون البني عشان يبانوا مجموعة واحدة)
      // Raw materials - wood and packaging materials (shown in the same brown color as one group)
      rawMaterials: {
        // أرصدة الخشب - كل نوع ليه رقم واحد، أو متقسم أنواع فرعية (subTypes) وإجماليه = مجموعهم
        // Wood balances - each type has one number, or is split into subTypes (its total = their sum)
        wood: {
          unit: "طن", // وحدة القياس - unit
          types: [
            { name: "برتقال", quantity: 120 }, // name = النوع، quantity = الكمية
            { name: "مانجو", quantity: 80 },
            { name: "جوافة", quantity: 45 },
            {
              name: "بلدي",
              // الأنواع الفرعية للبلدي - بلدي sub-types (بلدي total = their sum)
              subTypes: [
                { name: "جازوارينا", quantity: 60 },
                { name: "توت", quantity: 30 },
                { name: "زيتون", quantity: 25 },
              ] as ConfigWoodSubType[],
            },
            { name: "بيت نار", quantity: 40 },
          ] as ConfigWoodType[],
        },

        // مواد التعبئة - كل مادة ليها رقم واحد، تقدر تزود مادة جديدة بسطر جديد
        // Packaging materials - one number each; add a material by adding a line
        // name = المفتاح (زي erp.stock.packaging)، title = الاسم على الشاشة لو مختلف - the key, and the name on screen
        // quantity = الكمية، unit = وحدة القياس
        // icon = شكل الأيقونة: "plastic" (أكياس تعبئة)، "roll" (رول)، "bag" (كيس)، "tape" (بكر لاصق)
        // icon = icon shape: "plastic", "roll", "bag" or "tape"
        packaging: [
          { name: "أكياس تعبئة", quantity: 850, unit: "كجم", icon: "plastic" },
          { name: "رولات ربع", title: "رولات صغير وربع", quantity: 40, unit: "رول", icon: "roll" },
          { name: "رولات نص", title: "رولات وسط ونص", quantity: 35, unit: "رول", icon: "roll" },
          { name: "أكياس كيلو", title: "أكياس كبير وكيلو", quantity: 5000, unit: "كيس", icon: "bag" },
          { name: "أكياس 2 كيلو", title: "أكياس جامبو و2 كيلو", quantity: 3000, unit: "كيس", icon: "bag" },
          { name: "أكياس 3 كيلو", quantity: 2500, unit: "كيس", icon: "bag" },
          { name: "بكر لاصق", quantity: 0, unit: "عدد", icon: "tape" },
        ] as ConfigPackagingItem[],
      },

      // الشكاير - كل نوع شكاير متقسم أنواع (ناعم، خشن، مكمورة...) وتقدر تزود أو تشيل
      // Sacks - each sack type has variants (fine, coarse, ...); add or remove lines freely
      sacks: [
        {
          name: "شكاير برتقال", // اسم الشكاير - sack name
          unit: "شكارة", // وحدة القياس - unit
          variants: [
            { label: "ناعم", quantity: 766 }, // label = النوع، quantity = الكمية
            { label: "خشن", quantity: 520 },
            { label: "مكمورة", quantity: 0 },
          ] as ConfigVariant[],
        },
        {
          name: "شكاير مانجو",
          unit: "شكارة",
          variants: [
            { label: "ناعم", quantity: 80 },
            { label: "خشن", quantity: 204 },
          ] as ConfigVariant[],
        },
        {
          name: "شكاير جازوارينا",
          unit: "شكارة",
          variants: [
            { label: "ناعم", quantity: 1058 },
            { label: "خشن", quantity: 82 },
            { label: "مكمورة", quantity: 330 },
          ] as ConfigVariant[],
        },
      ] as ConfigSack[],
    },
  },

  // ============================================================
  // الجزء الثاني: الأحجام (بالبكسل - عشان تغير الحجم)
  // Part 2: SIZES (in pixels - to change sizes)
  // ============================================================

  sizes: {
    // الهيدر - الجزء العلوي بتاع الصفحة
    // Header - top section of the page
    header: {
      logoHeight: 56, // ارتفاع اللوجو في بكسل - logo height in pixels
      titleFontSize: 24, // حجم عنوان "لوحة متابعة المصنع" - title font size
      subtitleFontSize: 14, // حجم كلمة "الصفوة" - subtitle font size
      clockFontSize: 30, // حجم الساعة - clock font size
      pageTitleFontSize: 28, // حجم اسم الصفحة الحالية في نص الهيدر - current page title (header center) font size
      pageTitleIconSize: 28, // حجم أيقونة اسم الصفحة - current page title icon size
      // نقط الصفحات تحت اسم الصفحة (نقطة لكل صفحة شغالة، والحالية أعرض وبرتقاني) - page dots under the title
      pageDotSize: 8, // النقط الرمادي - the gray dots
      pageDotActiveWidth: 22, // عرض نقطة الصفحة الحالية - the current page pill width
      pageNumberFontSize: 17, // حجم "1 / 6" جنب النقط - the "1 / 6" number next to the dots
    },

    // أزرار التنقل بين الصفحات (فوق على الشمال في الهيدر) - page navigation buttons (header top-left)
    pageNav: {
      iconSize: 18, // حجم سهم الجاية/اللي فاتت - next/previous arrow size
      // التقليب: الصفحة الجاية بتطلع من تحت واللي فاتت بتنزل من فوق (مع ظهور تدريجي)
      // Page switch: the next page slides in from below, the previous one from above (with a fade)
      slideMs: 260, // مدة الحركة بالملي ثانية - slide duration (ms)
      slideDistance: 56, // المسافة اللي الصفحة بتتحركها بالبكسل - slide distance (px)
    },

    // الإضاءة الخفيفة ورا الكروت (بقع نور برتقالي وأزرق بتتحرك ببطء شديد) - soft ambient glow behind the cards
    ambient: {
      enabled: true, // true = شغالة، false = مقفولة خالص - on/off
      opacity: 0.18, // قوة الإضاءة من 0 لـ 1 (كل ما تكبر تبان أكتر، متعديش 0.3 عشان الكلام) - intensity 0..1 (keep under 0.3)
    },

    // الكروت - البطاقات اللي بتظهر البيانات
    // Cards - the cards showing data
    cards: {
      cardPadding: 16, // المسافة داخل البطاقة من الحواف - padding inside card
      gap: 16, // المسافة بين البطاقات - gap between cards
      borderRadius: 16, // تقويس حواف البطاقة - card border radius
    },

    // عرض كروت الصف العلوي (نسب من عرض الصف) - top row card widths (fr ratios)
    topRowColumns: {
      treasury: 0.62, // رصيد الخزنة (أضيق) - treasury (narrower)
      management: 0.68, // حضور الإدارة (أضيق) - management attendance (narrower)
      workers: 2.1, // حضور عمال (الأعرض، خد مكان الأفران والطرحات عشان كل الأسامي تبان) - workers attendance (widest)
      activity: 0.6, // كارت "اللي بيحصل دلوقتي" - the live activity card
    },

    // الخزنة - بطاقة رصيد الخزنة
    // Treasury - treasury balance card
    // المحتوى بيتوزع بالتساوي على طول الكارت - content is spread evenly over the card height
    treasury: {
      // الأرقام بتصغر لوحدها لو الكارت ضيق: الحجم = أصغر قيمة بين الـ Max والـ Scale% من عرض الكارت
      // Numbers shrink automatically on narrow cards: size = min(MaxSize px, Scale% of the card width)
      // رقم الرصيد = min(balanceMaxSize px, balanceScale cqi) - cqi = 1% من عرض كارت الخزنة نفسه
      // balance size = min(balanceMaxSize px, balanceScale cqi), cqi = 1% of the treasury card width
      balanceMaxSize: 92, // أكبر حجم لرقم الرصيد الكبير بالبكسل - max balance number size (px)
      balanceScale: 19, // رقم الرصيد = 19% من عرض الكارت (كان 17) - balance size as % of card width (was 17)
      balanceBaseLength: 10, // لو الرقم أطول من 10 حروف (زي 1,262,928.63) بيصغر بالنسبة عشان مايعدّيش الكارت - longer numbers shrink to stay inside
      currencyFontSize: 28, // حجم "ج.م" اللي تحت الرصيد - "ج.م" under the balance
      changeMaxSize: 26, // أكبر حجم لرقم تغيير اليوم (+144,429 ج.م) وأيقونته - max today's change badge size (px)
      changeScale: 7, // شارة التغيير = 7% من عرض الكارت لو أصغر من الـ Max - change badge size as % of card width
      changePaddingX: 20, // المسافة يمين وشمال جوه شارة التغيير - change badge horizontal padding
      changePaddingY: 10, // المسافة فوق وتحت جوه شارة التغيير - change badge vertical padding
      // "وارد اليوم" فوق و"منصرف اليوم" تحته، كل واحد بعرض الكارت. الأحجام = min(Max px, Scale cqi)
      // و cqi = 1% من عرض كارت الخزنة نفسه، والسهم على قد الكلمة
      // incoming on top of outgoing, each full card width; sizes = min(Max px, Scale cqi), cqi = 1% of the
      // treasury card width; the arrow follows the label size
      flowLabelMaxSize: 30, // أكبر حجم لكلمة "وارد اليوم" و "منصرف اليوم" - max incoming / outgoing label size (px)
      flowLabelScale: 9, // الكلمة = 9% من عرض الكارت - label size as % of card width
      flowMaxSize: 56, // أكبر حجم لرقم الوارد والمنصرف بالبكسل - max incoming / outgoing number size (px)
      flowScale: 15, // رقم الوارد/المنصرف = 15% من عرض الكارت - number size as % of card width
      flowBaseLength: 9, // لو الرقم أطول من 9 حروف (زي 12,156,729) بيصغر بالنسبة - longer numbers shrink to stay inside
      flowCurrencyMaxSize: 26, // أكبر حجم لـ "ج.م" تحت رقم الوارد والمنصرف - max "ج.م" size under incoming / outgoing
      flowCurrencyScale: 7, // "ج.م" = 7% من عرض الكارت - "ج.م" size as % of card width
      flowPadding: 10, // المسافة جوه مربع الوارد/المنصرف من كل ناحية - incoming / outgoing box padding (all sides)
      footerFontSize: 18, // حجم "رصيد الخزنة الحالي" اللي تحت - "رصيد الخزنة الحالي" footer
    },

    // الحضور - بطاقة حضور الإدارة مع الدونت
    // Attendance - management attendance card with donut chart
    // المحتوى بيتوزع بالتساوي على طول الكارت - content is spread evenly over the card height
    attendance: {
      donutSize: 170, // حجم الدونت بالبكسل (عرض وطول) - donut size in pixels (width = height)
      donutThickness: 18, // سماكة حلقة الدونت بالبكسل - donut ring thickness in pixels
      percentFontSize: 44, // حجم النسبة المئوية في وسط الدونت - percentage font size in donut center
      centerLabelFontSize: 18, // حجم "نسبة الحضور" اللي تحت النسبة - "نسبة الحضور" under the percentage
      countFontSize: 44, // حجم رقم الحاضر (أخضر) والغائب (أحمر) - present / absent number font size
      countLabelFontSize: 18, // حجم كلمة "حاضر" و "غائب" - "حاضر" / "غائب" label font size
      countPaddingY: 14, // المسافة فوق وتحت جوه مربع حاضر/غائب (كل ما تكبر المربع يطول) - vertical padding (bigger = taller box)
      listLabelFontSize: 16, // حجم كلمة "الحاضرين" / "الغائبين" / "لم يسجّلوا بعد" - list label font size
      chipFontSize: 16, // حجم الأسامي جوه الكبسولات - name chip font size
      minChipFontSize: 13, // لو الأسامي مش واخدة مكانها الخط بيصغر لحد كده، والأسامي عمرها ما بتستخبى - smallest chip size; names are never hidden
      chipPaddingX: 10, // المسافة يمين وشمال جوه الكبسولة - name chip horizontal padding
      chipPaddingY: 3, // المسافة فوق وتحت جوه الكبسولة - name chip vertical padding
    },

    // عمال الأرضية - بطاقة عمال الأرضية
    // Floor Workers - floor workers card
    floorWorkers: {
      minGroupTitleFontSize: 11, // أصغر حجم لاسم القسم لو مش واخد مكانه (الاسم عمره ما بيتقص) - smallest group name size; names are never cut
      // باقي مقاسات "حضور عمال" في sizes.page1 تحت - the other "حضور عمال" sizes are in sizes.page1 below
    },

    // كارت "اللي بيحصل دلوقتي" في الرئيسية - the main page live activity card
    activityCard: {
      spotlightHeight: 190, // ارتفاع الصندوق الكبير اللي فوق - the big box on top (px)
      spotlightAmountFontSize: 34, // المبلغ في الصندوق الكبير - the amount in the big box
      spotlightTitleFontSize: 18, // عنوان الحدث في الصندوق الكبير - the event title in the big box
      rowHeight: 58, // ارتفاع كل سطر في القايمة - each list row (px)
      rowFontSize: 14, // حجم الكلام في القايمة - list text size
      // شاشة أضيق من 1600 (لابتوب 1366): نفس المقاسات أصغر - screens under 1600 wide (1366 laptop): smaller
      compact: {
        spotlightHeight: 150,
        spotlightAmountFontSize: 24,
        spotlightTitleFontSize: 14,
        rowHeight: 46,
        rowFontSize: 12,
      },
    },

    // صفحة الإنتاج والأفران - the production page
    productionPage: {
      kpiTonsFontSize: 104, // رقم "إنتاج النهارده" (الأكبر، في عمود الشمال تحت آخر وزنة) - the biggest KPI (left column)
      kpiFontSize: 38, // الكروت الـ 3 الصغيرة تحته (الطرحات، متوسط الطرحة، الشهر) - the 3 small cards under it
      kpiSmallHeight: 126, // ارتفاع صف الكروت الـ 3 الصغيرة - the small cards row height
      kilnTonsFontSize: 28, // أطنان كل فرن - each kiln's tons
      kilnStatFontSize: 18, // عدد الطرحات وساعة آخر خروج تحت رسمة الفرن - exits count and last exit time under the kiln drawing
      kilnChipFontSize: 15, // شارة الحالة (شغالة / صيانة / متوقفة) - the status chip
      // عرض سطر الأرقام تحت رسمة الفرن اللي المقاسات معمولة عليه (أضيق = الخط بيصغر بنفس النسبة)
      // The kiln tile stats row width these sizes are made for (narrower = fonts shrink by the same ratio)
      kilnRowWidth: 270,
      // شاشة أضيق من 1600 (لابتوب 1366×768): نفس المقاسات أصغر - screens under 1600 wide (1366x768 laptop): smaller
      compact: {
        kpiTonsFontSize: 68,
        kpiFontSize: 24,
        kpiSmallHeight: 88,
        kilnTonsFontSize: 20,
        kilnStatFontSize: 13,
        kilnChipFontSize: 12,
        kilnRowWidth: 190,
      },
    },

    // صفحة الإنتاج: "آخر وزنة" (فوق الشمال) و"طرحات النهارده" (الكارت الكبير في النص)، كله بالبكسل
    // لو عمود الشمال ضيق أوي (أضيق من 340 بكسل) أرقام "آخر وزنة" بتصغر خطوة واحدة عشان متطلعش برّه الكارت
    // The production page: "آخر وزنة" (top left) and "طرحات النهارده" (the big middle card), all in px.
    // If the left column gets very narrow (under 340 px) the "آخر وزنة" sizes step down once so nothing overflows
    production: {
      // ===== "آخر وزنة": الوزن الكبير، وتحته سطور: ترول · دخلت فرن — غرفة · النوع · الساعة ومن قد ايه · الطرحة
      // "آخر وزنة": the big weight, then lines: trolley · kiln — room · type · time and how long ago · the batch
      lastTitleFontSize: 26, // عنوان "آخر وزنة" (عريض) - the card title (bold)
      lastIconSize: 32, // أيقونة الميزان - the scale icon
      lastWeightFontSize: 84, // الوزن الكبير "563 كجم" - the big weight
      lastNoWeightFontSize: 36, // "بدون وزن" مكان الرقم (رمادي) - "بدون وزن" instead of the number (gray)
      lastLineFontSize: 27, // السطور تحت الوزن - the lines under the weight
      // ===== طرحات النهارده: كارت لكل طرحة بيملا ارتفاعه (طرحة واحدة = المساحة كلها، اتنين = النص، ...)، وفيه:
      // سطر العنوان (الطرحة الأولى · الساعة · الفرن · الغرفة · النوع · المجموع) ورسمة لكل ترول وتحتها رقمه ووزنه.
      // كل الطرحات ظاهرة دايما (من غير "+N"): الشكل بيتغير مع العدد - production.batchLayout تحت
      // Today's batches: one card per batch filling the height (1 batch = the whole area, 2 = half each, ...) with a
      // title line and one drawing per trolley with its number and weight. Every batch is always shown (production.batchLayout)
      // عرض سطر العنوان اللي المقاسات دي معمولة عليه: لو الكارت أضيق (شاشة أصغر) الخط بيصغر بنفس النسبة، ولو لسه مش واخد
      // الشرايح بتنزل سطر تاني، والمجموع على الشمال عمره ما يتقص
      // The title row width these sizes are made for: a narrower card shrinks the fonts by the same ratio; if it still
      // doesn't fit the chips wrap to a second line, and the total on the left is never cut
      batchTitleRowWidth: 720,
      batchTitleFontSize: 26, // "الطرحة الأولى"
      batchTimeFontSize: 30, // الساعة - the time
      batchKilnFontSize: 24, // شرايح "فرن 4" و"غرفة 1" الخضرا (نفس المقاس) - the green kiln and room chips (same size)
      batchTypeFontSize: 26, // النوع بأيقونته (الكلمة كاملة) - the type with its icon (full word)
      batchTotalFontSize: 36, // المجموع "1,715 كجم" - the total
      // تحت كل ترول "ترول 6" و"610 كجم": بيكبروا مع ارتفاع الكارت بين الرقمين دول - under each trolley: grows with the
      // card height between these two sizes
      trolleyLabelMin: 18,
      trolleyLabelMax: 30,
      // شاشة أضيق من 1600 (لابتوب 1366×768): نفس الحاجات أصغر - screens under 1600 wide (1366x768 laptop): smaller
      compact: {
        lastTitleFontSize: 20,
        lastIconSize: 24,
        lastWeightFontSize: 52,
        lastNoWeightFontSize: 26,
        lastLineFontSize: 17,
        batchTitleRowWidth: 500,
        batchTitleFontSize: 16,
        batchTimeFontSize: 19,
        batchKilnFontSize: 15,
        batchTypeFontSize: 16,
        batchTotalFontSize: 22,
        trolleyLabelMin: 13,
        trolleyLabelMax: 22,
      },
    },

    // رصيد المخازن (الصفحة 2) - stock page (page 2)
    stockPage: {
      // ارتفاع كل قسم بالنسبة للتانيين - each section's height relative to the others
      rowHeights: {
        finished: 1, // فوق: المنتجات المعبأة والشكاير - top: packaged products + sacks
        rawMaterials: 1.45, // تحت: قسم المواد الخام كله - bottom: the whole raw materials block
      },
      // عرض المنتجات المعبأة والشكاير في الصف اللي فوق (نسب من عرض الصف) - top row widths (ratios)
      topColumns: {
        packaged: 60, // المنتجات المعبأة (على اليمين) - packaged products (right)
        sacks: 40, // الشكاير (على الشمال) - sacks (left)
      },
      // عرض كل كارت جوه قسم الشكاير بالنسبة لبعض (بالترتيب: برتقال، مانجو، جازوارينا)، مانجو أضيق عشان فيه نوعين بس
      // Each card's width inside the sacks section (orange, mango, casuarina); mango has two types only
      sackColumns: [1, 0.8, 1],
      // تعويض أرقام الأنواع عن تضييق الكروت فوق (الرقم بيتحسب من عرض العمود): الرقم مضروب في المعامل ده عشان يفضل نفس حجمه قبل التضييق
      // ولو رقم مش واخد مكانه بيصغر 1px لوحده لحد ما يدخل، فعمره ما بيتقص
      // Variant-number boost for the narrower top cards (numbers follow the column width): the number is multiplied by this
      // so it keeps its pre-narrowing size. A number that doesn't fit still steps down 1px at a time, so it's never cut
      packagedNumberBoost: 1.055, // المنتجات المعبأة - packaged products
      sackNumberBoost: [1.09, 1.66, 1.09], // برتقال، مانجو، جازوارينا - orange, mango, casuarina
      // كروت الصف اللي فوق (المعبأة والشكاير) أضيق، فالمسافات جواها أقل عشان أرقام الإجمالي تفضل بنفس حجمها
      // The top-row cards are narrower, so their inner spacing is smaller and the total numbers keep their size
      topCardPaddingX: 7, // المسافة يمين وشمال جوه الكارت (العادي 10) - card left/right padding (normally 10)
      topCardTotalGap: 4, // المسافة بين كلمة "الإجمالي" والرقم (العادي 8) - gap between "الإجمالي" and its number (normally 8)
      // ارتفاع الأخشاب ومواد التعبئة جوه قسم المواد الخام - wood vs packaging height inside raw materials
      rawMaterialsRows: {
        wood: 1.5, // الأخشاب - wood
        packaging: 0.7, // مواد التعبئة (كروتها فيها رقم واحد بس) - packaging materials (one number per card)
      },
      subGroupTitleFontSize: 17, // حجم عناوين "الأخشاب" و"مواد التعبئة" جوه المواد الخام - sub-group title font size
      sectionTitleFontSize: 22, // حجم عناوين الأقسام (المنتجات المعبأة، أرصدة الخشب، الشكاير) - section title font size
      imageWidth: 44, // عرض صورة المنتج - product image width
      imageHeight: 44, // ارتفاع صورة المنتج - product image height
      nameFontSize: 18, // حجم اسم الكارت (ربع كيلو، برتقال، شكاير مانجو...) - card name font size
      variantLabelFontSize: 13, // حجم اسم النوع (عادي، كامل، ناعم، خشن...) - type label font size
      minVariantLabelFontSize: 11, // أصغر حجم لاسم النوع لو مش واخد مكانه (بدل ما يتقص) - smallest type label size (instead of cutting it)
      numberFontSize: 30, // حجم رقم الكمية (بيصغر لوحده لو مش واخد العرض) - quantity font size (auto-shrinks to fit the width)
      singleNumberFontSize: 34, // حجم الرقم الكبير في الكروت اللي فيها رقم واحد (مواد التعبئة والخشب العادي) - big number in one-number cards
      subTypeNumberFontSize: 26, // حجم أرقام أنواع البلدي (جازوارينا/توت/زيتون) - بلدي sub-type numbers
      minNumberFontSize: 18, // أصغر حجم للرقم لما يصغر - smallest quantity font size when shrinking
      unitFontSize: 14, // حجم الوحدة الصغيرة جنب الرقم الكبير (كجم/رول/كيس/طن) - small unit next to the big number
    },

    // صف "الإجمالي" في كروت الصفحة 2 - the "الإجمالي" (total) rows on page 2
    page2: {
      totalFontSize: 30, // حجم رقم "الإجمالي" تحت كل كارت - card total number font size
      minTotalFontSize: 18, // أصغر حجم لرقم الإجمالي لو مش واخد مكانه - smallest total number size when it doesn't fit
      totalLabelFontSize: 16, // حجم كلمة "الإجمالي" - "الإجمالي" label font size
      totalUnitFontSize: 14, // حجم وحدة القياس جنب الإجمالي (باكت/طن/شكارة) - unit next to the total
      sectionTotalFontSize: 24, // حجم رقم "إجمالي الخشب" فوق قسم الخشب - wood grand total font size
      variantNumberMaxSize: 32, // أكبر حجم لأرقام الأنواع (عادي/كامل/ناعم/خشن...) - biggest variant number size
      variantNumberScale: 36, // نسبة الرقم من عرض العمود (كل ما تزود الرقم يكبر، لو زاد أوي ممكن الأرقام تتداخل) - number size as % of the column width
    },

    // كارت "حضور عمال" في الصفحة 1 - the "حضور عمال" card on page 1
    // ارتفاع مصنع الإنتاج والجزء اللي تحته بالنسبة لبعض (مش بكسل) - factory vs bottom area height, as ratios (not px)
    page1: {
      // الطول بيتقسم على قد الأسامي (حاضر + غائب) في كل قسم، ومفيش scroll خالص:
      // لو قسم لسه مش واخد مكانه، خط الأسامي فيه هو بس بيصغر لحد minWorkerChipFontSize، والأسامي عمرها ما بتستخبى
      // Heights follow each section's names (present + absent), no scroll anywhere: if a section still doesn't
      // fit, only that section's chip font shrinks, down to minWorkerChipFontSize; names are never hidden
      minWorkerChipFontSize: 14, // أصغر حجم لأسامي العمال - smallest worker name size (px)

      // مقاسات الكلام جوه "حضور عمال" (بكسل) - text sizes inside "حضور عمال" (px)
      workerChipFontSize: 20, // حجم أسامي العمال (حاضر وغائب) - لو كتير بتعمل scroll جوه الكارت - worker name chips (present and absent)
      workerChipPaddingX: 10, // المسافة يمين وشمال جوه الكبسولة - chip horizontal padding
      workerChipPaddingY: 2, // المسافة فوق وتحت جوه الكبسولة - chip vertical padding
      workerChipLineHeight: 1.3, // ارتفاع سطر الكبسولة بالنسبة لحجم الخط (أصغر = سطور أكتر) - chip line height vs font size
      workerTitleFontSize: 20, // اسم القسم (مصنع إنتاج، عمال تعبئة، سواقين...) - section name
      workerSubTitleFontSize: 18, // اسم المجموعة جوه مصنع الإنتاج (عمال إنتاج، ورشة، أوبريتر) - factory sub-group name
      workerNumberFontSize: 26, // رقم الحاضرين في كل قسم - present count per section
      workerTotalFontSize: 17, // "/ الإجمالي" جنب رقم الحاضرين - "/ total" next to the present count
      workerAbsentLabelFontSize: 16, // كلمة "غائب" في أول سطر الأسامي الحمرا - the red "غائب" label
      workerBoxPadding: 10, // المسافة جوه كل قسم (تعبئة، يومية، سواقين...) - padding inside each section box
      workerNestedBoxPadding: 8, // المسافة جوه أقسام مصنع الإنتاج - padding inside the factory sub-boxes

      // شاشة أضيق من compactMaxWidth (زي 1366): نفس المقاسات اللي فوق بس أصغر شوية عشان الأسامي ماتتقصش
      // Screens narrower than compactMaxWidth (e.g. 1366): the same sizes as above, a bit smaller so names aren't cut
      compactMaxWidth: 1599,
      compact: {
        // أصغر حجم لأسامي العمال على الشاشة الضيقة - smallest worker name size on narrow screens (px)
        minWorkerChipFontSize: 12,
        workerChipFontSize: 17,
        workerChipPaddingX: 4,
        workerChipPaddingY: 0,
        workerChipLineHeight: 1.2,
        workerTitleFontSize: 15,
        workerSubTitleFontSize: 14,
        workerNumberFontSize: 20,
        workerTotalFontSize: 13,
        workerAbsentLabelFontSize: 13,
        workerBoxPadding: 6,
        workerNestedBoxPadding: 5,
      },
    },

    // الصدقات (الصفحة 3) - charity page (page 3)
    // الأرقام الكبيرة بتصغر لوحدها لو الكارت صغير (شاشة أقصر) - big numbers shrink by themselves on smaller cards
    charityPage: {
      summaryHeight: 84, // ارتفاع الشريط اللي فوق (إجمالي الأرصدة / صرف اليوم / صرف الشهر) - top summary strip height
      summaryNumberFontSize: 34, // حجم أرقام الشريط اللي فوق - summary numbers font size
      fundNameFontSize: 26, // حجم اسم الصندوق - fund name font size
      fundIconSize: 26, // حجم أيقونة الخزنة جنب اسم الصندوق - vault icon size
      monthOutFontSize: 18, // حجم "صرف الشهر" فوق على الشمال - "صرف الشهر" chip font size
      recentRowHeight: 32, // ارتفاع كل سطر في "آخر العمليات" - last operations row height (px)
      recentFontSize: 15, // حجم الكلام في "آخر العمليات" - last operations font size
    },

    // مبيعات المناديب (الصفحة 3) - reps sales page
    salesPage: {
      summaryHeight: 64, // ارتفاع الشريط اللي فوق (إجمالي الشهر مقابل التارجت) - top summary strip height
      summaryNumberFontSize: 32, // حجم أرقام الشريط اللي فوق - summary numbers font size
      nameFontSize: 30, // حجم اسم المندوب - rep name font size
      avatarSize: 56, // صورة المندوب الدايرية جنب اسمه (public/reps/<id>.jpg) - the rep's round photo next to his name
      vanFontSize: 15, // حجم اسم العربية (سوزوكي 4) - van chip font size
      monthNumberFontSize: 64, // حجم رقم مبيعات الشهر - month packets number size (px)
      labelFontSize: 16, // حجم العناوين الصغيرة (مبيعات الشهر، آخر يوم بيع...) - small labels
      lastDayNumberFontSize: 30, // حجم رقم باكتات آخر يوم بيع - last selling day packets size
      infoFontSize: 16, // حجم سطر التارجت وآخر يوم بيع - target line and last selling day
      progressHeight: 14, // سُمك شريط التارجت - target progress bar thickness
      percentFontSize: 22, // حجم نسبة التارجت - target percentage size
      chipFontSize: 16, // حجم كبسولات المنتجات (ربع / نص / كيلو...) - product chips font size
      cardGap: 12, // المسافة بين أجزاء الكارت - space between the parts of a card
      debtNumberFontSize: 22, // حجم رقم المديونية برّه (تحت آخر يوم بيع) - outstanding debt number (under the last selling day)
      debtBoxGap: 6, // المسافة بين خانة آخر يوم بيع وخانة المديونية - gap between the last-day box and the debt box
      // دايرة نسبة التارجت (زي دونت الحضور): برتقاني تحت التارجت، أخضر ولامع لو وصل - target ring (like the attendance donut)
      donutSize: 150, // حجم الدايرة بالبكسل (عرض = طول) - ring size in px (width = height)
      donutThickness: 16, // سُمك الدايرة - ring thickness
      donutPercentFontSize: 38, // حجم النسبة في نص الدايرة - percentage in the middle of the ring
      donutLabelFontSize: 14, // حجم كلمة "من التارجت" تحت النسبة - "من التارجت" under the percentage
      // لو الكارت أقصر من كده (شاشة لابتوب 1366×768) بتتطبق المقاسات الأصغر دي. التلفزيون مش بيتأثر
      // Cards shorter than this (a 1366x768 laptop) use the smaller sizes below. The TV is not affected
      compactBelowCardHeight: 330,
      compact: {
        donutSize: 104,
        donutThickness: 12,
        donutPercentFontSize: 26,
        donutLabelFontSize: 11,
        nameFontSize: 24,
        avatarSize: 44,
        vanFontSize: 13,
        monthNumberFontSize: 50,
        labelFontSize: 14,
        lastDayNumberFontSize: 22,
        infoFontSize: 14,
        progressHeight: 10,
        percentFontSize: 18,
        chipFontSize: 14,
        cardGap: 6,
        debtNumberFontSize: 17,
        debtBoxGap: 4,
      },
      // لسه مش مكفي (شاشة أقصر، أو شارات كتير)؟ الكارت بينزل درجة كمان: tight وبعدين mini. "آخر يوم بيع" بيبقى سطر واحد
      // Still not fitting (a shorter window, or many badges)? The card steps down again: tight, then mini. "آخر يوم بيع" becomes one line
      tight: {
        donutSize: 76, donutThickness: 9, donutPercentFontSize: 19, donutLabelFontSize: 9, nameFontSize: 20, avatarSize: 36, vanFontSize: 12,
        monthNumberFontSize: 40, labelFontSize: 13, lastDayNumberFontSize: 18, infoFontSize: 13, progressHeight: 8, percentFontSize: 16,
        chipFontSize: 13, cardGap: 5, debtNumberFontSize: 15, debtBoxGap: 4,
      },
      mini: {
        donutSize: 50, donutThickness: 6, donutPercentFontSize: 13, donutLabelFontSize: 0, nameFontSize: 18, avatarSize: 32, vanFontSize: 12,
        monthNumberFontSize: 30, labelFontSize: 12, lastDayNumberFontSize: 15, infoFontSize: 12, progressHeight: 6, percentFontSize: 14,
        chipFontSize: 12, cardGap: 4, debtNumberFontSize: 13, debtBoxGap: 2,
      },
    },

    // الموزعين (الصفحة 4) - distributors page
    distributorsPage: {
      summaryHeight: 64, // ارتفاع الشريط اللي فوق - top summary strip height
      summaryNumberFontSize: 32, // حجم أرقام الشريط اللي فوق - summary numbers font size
      featuredWidth: 1.15, // عرض عمود الموزع الكبير بالنسبة لكل عمود من التانيين (1 = نفس العرض) - featured column width vs each other column
      nameFontSize: 28, // حجم اسم الموزع - distributor name font size
      featuredNameFontSize: 40, // حجم اسم الموزع الكبير - featured name font size
      tallNameFontSize: 34, // حجم اسم الموزع اللي في عمود لوحده (fullHeight) - name size of a fullHeight card
      packetsFontSize: 56, // حجم رقم سحب الشهر بالباكت - month packets number size (px)
      featuredPacketsFontSize: 96, // حجم رقم سحب الشهر في الكارت الكبير - featured month packets size (px)
      tallPacketsFontSize: 80, // حجم رقم سحب الشهر في كارت fullHeight - month packets size in a fullHeight card
      amountFontSize: 22, // حجم المبلغ بالجنيه - amount size
      featuredAmountFontSize: 34, // حجم المبلغ في الكارت الكبير - featured amount size
      tallAmountFontSize: 30, // حجم المبلغ في كارت fullHeight - amount size in a fullHeight card
      labelFontSize: 16, // حجم العناوين الصغيرة - small labels
      infoFontSize: 17, // حجم عدد الطلبيات وآخر طلبية - orders count / last order text
      chipFontSize: 16, // حجم كبسولات المنتجات - product chips font size
      featuredChipFontSize: 20, // حجم كبسولات المنتجات في الكارت الكبير - featured product chips
      tallChipFontSize: 18, // حجم كبسولات المنتجات في كارت fullHeight - product chips in a fullHeight card
      lateDays: 10, // لو آخر طلبية من أكتر من كده يوم تظهر برتقاني كتحذير - last order older than this many days shows orange
      cardGap: 12, // المسافة بين أجزاء الكارت - space between the parts of a card
      // لو الكروت الصغيرة أقصر من كده (شاشة لابتوب 1366×768) بتتطبق المقاسات الأصغر دي. التلفزيون مش بيتأثر
      // Small cards shorter than this (a 1366x768 laptop) use the smaller sizes below. The TV is not affected
      compactBelowCardHeight: 330,
      compact: {
        nameFontSize: 22,
        featuredNameFontSize: 32,
        packetsFontSize: 44,
        featuredPacketsFontSize: 80,
        amountFontSize: 18,
        featuredAmountFontSize: 28,
        labelFontSize: 14,
        infoFontSize: 14,
        chipFontSize: 14,
        featuredChipFontSize: 17,
        tallNameFontSize: 28,
        tallPacketsFontSize: 64,
        tallAmountFontSize: 24,
        tallChipFontSize: 15,
        cardGap: 6,
      },
    },

    // الخزن والمحافظ (الصفحة 5) - wallets page
    // الأرقام = min(Max px, Scale cqi) و cqi = 1% من عرض الكارت نفسه، فالرقم عمره ما بيخرج برّه الكارت
    // Numbers = min(Max px, Scale cqi), cqi = 1% of the card's own width, so a number never overflows its card
    wallets: {
      summaryHeight: 76, // ارتفاع الشريط اللي فوق (إجمالي الخزن والمحافظ) - top strip height
      summaryNumberFontSize: 44, // حجم رقم الإجمالي - total number size
      summaryFlowFontSize: 24, // حجم وارد/منصرف اليوم في الشريط اللي فوق - today's in/out in the top strip
      nameMaxSize: 34, // أكبر حجم لاسم المحفظة - max wallet name size (px)
      nameScale: 6.5, // اسم المحفظة = 6.5% من عرض الكارت لو أصغر - name size as % of card width
      iconSize: 68, // حجم رسمة المحفظة / ماكينة فوري - wallet / Fawry picture size (px)
      balanceLabelFontSize: 18, // حجم كلمة "الرصيد" - "الرصيد" label
      balanceMaxSize: 72, // أكبر حجم لرقم الرصيد - max balance number size (px)
      balanceScale: 12, // رقم الرصيد = 12% من عرض الكارت لو أصغر - balance size as % of card width
      flowMaxSize: 30, // أكبر حجم لرقم الوارد / المنصرف - max incoming / outgoing number size (px)
      flowScale: 5.5, // رقم الوارد / المنصرف = 5.5% من عرض الكارت لو أصغر - in/out number size as % of card width
      flowLabelFontSize: 18, // حجم كلمة "وارد اليوم" / "منصرف اليوم" - in/out label
      lastMoveMaxSize: 17, // أكبر حجم لسطر "آخر حركة" - max "آخر حركة" line size
      lastMoveScale: 3.1, // سطر "آخر حركة" = 3.1% من عرض الكارت لو أصغر - "آخر حركة" size as % of card width
      cardGap: 12, // المسافة بين أجزاء الكارت - space between the parts of a card
      // لو الكارت أقصر من كده (شاشة لابتوب 1366×768) بتتطبق المقاسات الأصغر دي. التلفزيون مش بيتأثر
      // Cards shorter than this (a 1366x768 laptop) use the smaller sizes below. The TV is not affected
      compactBelowCardHeight: 400,
      compact: {
        nameMaxSize: 24,
        iconSize: 40,
        balanceLabelFontSize: 14,
        balanceMaxSize: 48,
        flowMaxSize: 20,
        flowLabelFontSize: 14,
        lastMoveMaxSize: 14,
        cardGap: 4,
      },
    },

    // كروت الصناديق في الصفحة 3 - مربع "الرصيد" صغير في النص، وتحته "آخر العمليات" بياخد باقي الكارت
    // Page 3 fund cards: a compact centered "الرصيد" box; "آخر العمليات" fills the rest of the card
    page3: {
      balanceNumberSize: 64, // حجم رقم الرصيد بالبكسل (أخضر زي "إجمالي أرصدة الصدقات") - balance number size (px)
      balanceCurrencySize: 26, // حجم "ج.م" جنب رقم الرصيد - "ج.م" next to the balance number (px)
      balanceLabelFontSize: 20, // حجم كلمة "الرصيد" فوق الرقم - "الرصيد" label above the number
      // عدد العمليات في "آخر العمليات" (صرف وإيداع بس، الأحدث الأول) - لو زودته اتأكد إن الكارت لسه كافي على التلفزيون
      // How many operations "آخر العمليات" shows (صرف / إيداع only, newest first) - check the TV still fits if raised
      recentOpsCount: 4,
    },
  },

  // ============================================================
  // شاشة الأوبريتر (/operator): تسجيل الطرحات من الموبايل - من أي مكان
  // The operator screen (/operator): registering kiln exits from a phone, from anywhere
  // ============================================================
  // - الدخول برقم سري 4 أرقام في متغير البيئة OPERATOR_PIN (بيتشيك على السيرفر)، والكوكي 30 يوم
  // - الوزنات المستنية: الإيجنت بيبعت POST /api/scale/pending (x-it-secret) وبتتخزن في Upstash Redis 24 ساعة
  // - الوزن المباشر: الإيجنت بيبعته لـ POST /api/scale/live والموبايل بيقراه من Vercel (من أي مكان، من غير الشبكة المحلية)
  // - Login with the 4-digit OPERATOR_PIN env var (checked on the server), cookie for 30 days
  // - Pending weighings: the agent POSTs /api/scale/pending (x-it-secret), kept in Upstash Redis for 24 h
  // - Live weight: the agent POSTs /api/scale/live and phones read it from Vercel (anywhere, no LAN)
  operator: {
    // الأفران بالترتيب: الزرار بيكتب الرقم، والقيمة اسم الـ Workstation في ERPNext بالظبط
    // Kilns in order: the button shows the number, the value is the exact ERPNext Workstation name
    kilns: ["فرن 1", "فرن 2", "فرن 3", "فرن 4", "فرن 5", "فرن 6"],
    rooms: ["1", "2"], // نفس خيارات حقل room - same as the room Select options
    // حقول Kiln Exit: الصافي من erp.batches.weightField، والممتلئ/الفاضي من fullWeightField/emptyWeightField
    // manualField = Check "اتكتب بالإيد" (لو مش موجود في الـ DocType مش بيتكتب - ضيفه من Customize Form)
    // Kiln Exit fields: net / gross / tare from erp.batches; manualField is a Check written only if the DocType has it
    manualField: "manual_entry",
    trolleyDoctype: "Trolley", // trolley_no (رقم) + empty_weight_kg (الوزن الفاضي)
    pendingPollSeconds: 3, // كل قد ايه بنسأل على الوزنات المستنية والصفحة مفتوحة وظاهرة - while open and visible
    todayPollSeconds: 30, // "آخر الطرحات" - the today list
    pendingTtlHours: 24, // الوزنة المستنية بتتمسح لوحدها بعد كده - a pending weighing expires after this
    duplicateTrolleyMinutes: 10, // تحذير لو نفس الترول اتسجل في آخر كام دقيقة - warn if the trolley was saved this recently
    // الوزن المباشر من /api/scale/live (الإيجنت بيبعته لـ Vercel) - مفيش أي طلب على شبكة المصنع من الموبايل
    // Live weight from /api/scale/live (the agent posts it to Vercel) - the phone never calls the factory LAN
    livePollSeconds: 2, // كل قد ايه والصفحة ظاهرة - how often, while the page is visible
    liveStaleSeconds: 60, // مفيش تحديث من الإيجنت من المدة دي = "الميزان مش متصل" - no update for this long = disconnected
    maxKg: 5000, // أكبر وزن مقبول - the largest accepted weight
    sessionDays: 30,
  },

  // ============================================================
  // الجزء التالت: ألوان الصفحة 2 (رصيد المخازن)
  // Part 3: page 2 (stock) colors
  // ============================================================

  page2: {
    // لون كل قسم: الخط الجانبي والأيقونة والخلفية الخفيفة وإطار الكروت ورقم الإجمالي
    // Each section's accent color: side bar, icon, faint background, card borders and total numbers
    // اكتب اللون بالشكل ده "#RRGGBB" - use the "#RRGGBB" format
    colors: {
      packaged: "#FF7A00", // المنتجات المعبأة (برتقالي) - packaged products (orange)
      sacks: "#10B981", // الشكاير (أخضر زمردي) - sacks (emerald green)
      rawMaterials: "#C8873A", // المواد الخام: الأخشاب ومواد التعبئة (بني خشبي) - raw materials: wood + packaging (wood brown)
    },
  },
};
