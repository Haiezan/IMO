"""Set the family administrator password from the Windows host console."""
import argparse
from getpass import getpass
from pathlib import Path
from lan import DEFAULT_DATABASE, provision_admin

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, default=DEFAULT_DATABASE)
    args = parser.parse_args()
    print("设置管理员密码。已有管理员会保留用户名并更新密码。")
    while True:
        password = getpass("新密码（8 至 128 位，输入时不显示）：")
        if 8 <= len(password) <= 128 and password == getpass("再次输入："):
            break
        print("密码长度不符或两次输入不同，请重试。")
    print("管理员用户名：", provision_admin(args.database, password))
