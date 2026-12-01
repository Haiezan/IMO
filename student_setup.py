"""在家庭服务主机上为学生创建练习账号。"""
import argparse
import sqlite3
from contextlib import closing
from getpass import getpass
from pathlib import Path

from lan import DEFAULT_DATABASE, account_name, connect, initialize, insert_student


def provision_student(path, name, password, grade):
    name = account_name(name, password)
    initialize(path)
    with closing(connect(path)) as db:
        try:
            insert_student(db, name, password, grade)
        except sqlite3.IntegrityError as err:
            if err.sqlite_errorcode == sqlite3.SQLITE_CONSTRAINT_UNIQUE:
                raise ValueError("这个用户名已有账号。请换一个名字，或使用原账号登录。") from None
            raise
    return name


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, default=DEFAULT_DATABASE)
    args = parser.parse_args()
    print("创建学生账号。数据库路径", args.database.resolve())
    name = input("学生用户名（1 至 48 个字符）：")
    try:
        grade = int(input("所在年级（1 至 8）："))
    except ValueError:
        parser.exit(1, "请选择一至八年级。\n")
    password = getpass("学生密码（8 至 128 位，输入时不显示）：")
    if getpass("再次输入密码：") != password:
        parser.exit(1, "两次输入的密码不同。\n")
    try:
        saved = provision_student(args.database, name, password, grade)
    except (ValueError, OSError, sqlite3.Error) as err:
        parser.exit(1, f"{err}\n")
    print("已创建学生账号。登录用户名", saved)


if __name__ == "__main__":
    main()
