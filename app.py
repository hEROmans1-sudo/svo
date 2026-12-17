import re
from datetime import date, timedelta
from flask import Flask, render_template, request, redirect, url_for, session, abort, send_file
from flask_sqlalchemy import SQLAlchemy
from openpyxl import Workbook

app = Flask(__name__)
app.config["SECRET_KEY"] = "СМЕНИТЕ-СЕКРЕТ-НА-СВОЙ-случайный-набор-символов"
app.config["SQLALCHEMY_DATABASE_URI"] = "sqlite:///claims.db"
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
db = SQLAlchemy(app)

# ---- Менеджеры: логин -> пароль. Поменяйте значения на свои. ----
MANAGERS = {
    "elena": "Lena-2026",
    "dasha": "Dasha-2026",
}

BRANCHES = ["Некст", "Ровесник", "Спарта", "Волжский"]
PHONE_RE = re.compile(r"^8\d{10}$")                       # ровно 89000000000
NAME_RE = re.compile(r"^[А-ЯЁа-яёA-Za-z -]+$")           # буквы, пробел, дефис

def is_manager():
    return session.get("manager") in MANAGERS

@app.before_request
def protect():
    if request.endpoint and request.endpoint != "login" and request.endpoint != "static":
        if not is_manager():
            return redirect(url_for("login", next=request.path))

# ---------- Модель ----------
class Claim(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    branch = db.Column(db.String(24))
    parent_name = db.Column(db.String(120))
    parent_phone = db.Column(db.String(11))
    child_name = db.Column(db.String(120))
    age_group = db.Column(db.String(16))   # старшая / младшая
    age = db.Column(db.Integer)
    sunday = db.Column(db.Date)            # выбранное воскресенье
    comment = db.Column(db.String(200))
    created_at = db.Column(db.DateTime, server_default=db.func.now())

# ---------- Воскресенья: от ближайшего до 31 июля включительно ----------
def sundays():
    today = date.today()
    days = (6 - today.weekday()) % 7       # 0 = пн … 6 = вс
    start = today + timedelta(days=days)
    end = date(today.year, 7, 31)
    if start > end:                        # уже август — берём июль следующего года
        end = date(today.year + 1, 7, 31)
    d = start
    while d <= end:
        yield d
        d += timedelta(days=7)

def fmt(d):
    return d.strftime("%d.%m.%Y")

# ---------- Вход ----------
@app.route("/", methods=["GET", "POST"])
def login():
    if is_manager():
        return redirect(url_for("index"))
    error = None
    if request.method == "POST":
        login_ = request.form.get("login", "").strip().lower()
        pw = request.form.get("password", "")
        if MANAGERS.get(login_) == pw:
            session["manager"] = login_
            return redirect(request.args.get("next") or url_for("index"))
        error = "Неверный логин или пароль"
    return render_template("login.html", error=error)

@app.route("/logout")
def logout():
    session.clear()
    return redirect(url_for("login"))

# ---------- Главная: две кнопки ----------
@app.route("/index")
def index():
    return render_template("index.html")

# ---------- Заявка ----------
@app.route("/form", methods=["GET", "POST"])
def form():
    if request.method == "POST":
        branch = request.form.get("branch", "")
        parent_name = request.form.get("parent_name", "").strip()
        parent_phone = request.form.get("parent_phone", "").strip()
        child_name = request.form.get("child_name", "").strip()
        age_group = request.form.get("age_group", "")
        age = request.form.get("age", "")
        sunday_iso = request.form.get("sunday", "")
        comment = request.form.get("comment", "").strip()[:200]

        err = None
        if branch not in BRANCHES:
            err = "Выберите филиал"
        elif not NAME_RE.fullmatch(parent_name) or not NAME_RE.fullmatch(child_name):
            err = "ФИО — только буквы и дефис"
        elif not PHONE_RE.fullmatch(parent_phone):
            err = "Телефон: ровно 11 цифр, начиная с 8 (формат 89000000000)"
        elif age_group not in ("старшая", "младшая"):
            err = "Выберите возрастную группу"
        elif not age.isdigit() or not (
            (age_group == "старшая" and 13 <= int(age) <= 18)
            or (age_group == "младшая" and 7 <= int(age) <= 12)
        ):
            err = "Возраст не подходит выбранной группе"
        else:
            try:
                sunday = date.fromisoformat(sunday_iso)
                if sunday.weekday() != 6 or sunday not in set(sundays()):
                    err = "Выберите дату из списка"
            except ValueError:
                err = "Выберите дату из списка"

        if err:
            return render_template("form.html", error=err, **request.form.to_dict(),
                                   sundays=list(sundays()), fmt=fmt,
                                   ages={"старшая": range(13, 19), "младшая": range(7, 13)})

        db.session.add(Claim(branch=branch, parent_name=parent_name,
                             parent_phone=parent_phone, child_name=child_name,
                             age_group=age_group, age=int(age),
                             sunday=date.fromisoformat(sunday_iso), comment=comment))
        db.session.commit()
        return redirect(url_for("form_ok"))

    return render_template("form.html", sundays=list(sundays()), fmt=fmt,
                           ages={"старшая": range(13, 19), "младшая": range(7, 13)})

@app.route("/form-ok")
def form_ok():
    return render_template("form_ok.html")

# ---------- База данных ----------
COLUMNS = [
    ("comment", "Комментарии"),
    ("branch", "Филиал"),
    ("age_group", "Возрастная группа"),
    ("child_name", "Имя ребёнка"),
    ("age", "Возраст ученика"),
    ("parent_name", "Имя родителя"),
    ("parent_phone", "Телефон родителя"),
    ("created_at", "Записано"),
]

@app.route("/database")
def database():
    q = Claim.query

    # текстовые фильтры по каждому столбцу
    for col, _ in COLUMNS:
        v = request.args.get(col, "").strip()
        if v:
            q = q.filter(getattr(Claim, col).ilike(f"%{v}%"))

    # сортировка: по умолчанию — новые записи сверху
    sort = request.args.get("sort", "created_at")
    if sort not in [c for c, _ in COLUMNS]:
        sort = "created_at"
    if sort == "created_at":
        q = q.order_by(Claim.created_at.desc())
    else:
        q = q.order_by(getattr(Claim, sort).asc())

    rows = q.all()
    return render_template("database.html", rows=rows, columns=COLUMNS,
                           filters={c: request.args.get(c, "") for c, _ in COLUMNS},
                           sort=sort)

# ---------- Выгрузка в Excel ----------
@app.route("/export.xlsx")
def export():
    wb = Workbook()
    ws = wb.active
    ws.title = "Заявки"
    ws.append([title for _, title in COLUMNS])
    for c in Claim.query.order_by(Claim.created_at.desc()).all():
        ws.append([c.comment, c.branch, c.age_group, c.child_name, c.age,
                   c.parent_name, c.parent_phone,
                   c.created_at.strftime("%d.%m.%Y %H:%M") if c.created_at else ""])
    ws.freeze_panes = "A2"
    for col in ws.columns:
        max_len = max((len(str(cell.value or "")) for cell in col), default=10)
        ws.column_dimensions[col[0].column_letter].width = min(max_len + 3, 40)
    path = f"/tmp/claims_{date.today():%Y-%m-%d}.xlsx"
    wb.save(path)
    return send_file(path, as_attachment=True,
                     download_name=f"claims_{date.today():%Y-%m-%d}.xlsx",
                     mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")

if __name__ == "__main__":
    with app.app_context():
        db.create_all()
    app.run(host="0.0.0.0", port=5000, debug=False)
