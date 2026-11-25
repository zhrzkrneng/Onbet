# قوانین پروژه Onbet

- زبان ارتباط و مستندات: **فارسی**.
- مخزن: https://github.com/zhrzkrneng/Onbet.git (شاخه `main`).

## قوانین اجباری
1. **قبل از هر پیاده‌سازی**، درخواست را با اسکیل `ui-design-sync` به آرشیو UI (`docs/ui-ux/`) و نمونه بصری (`design/prototype/`) اضافه کن و به کاربر نشان بده.
2. تغییرات بک‌اند را با اسکیل `backend-archive` در `docs/backend/` ثبت کن.
3. برای معرفی UI از اسکیل `ui-archive-fa` استفاده کن.
4. **پس از هر تغییر معنادار: commit و push** به GitHub (Conventional Commits). هیچ تغییری بدون push باقی نماند.
5. کامیت‌ها با هویت گیت کاربر ثبت شوند؛ خط Co-Authored-By مربوط به هوش مصنوعی اضافه نشود.
6. از `git push --force` بدون اجازه صریح استفاده نکن.

## ساختار
```
docs/ui-ux/      آرشیو UI/UX + CHANGELOG
docs/backend/    آرشیو بک‌اند + CHANGELOG
design/prototype نمونه بصری HTML
apps/            (بعد از تأیید طراحی) web، admin، api
```
