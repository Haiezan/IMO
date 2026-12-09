"""Serve HTTPS and the original HTTP bookmarks on the existing family LAN port."""
from http.server import ThreadingHTTPServer
import os
from pathlib import Path
import socket
import ssl
import sys

FOLDER = Path(os.getenv("MATHATLAS_TLS_FOLDER") or (Path(os.getenv("LOCALAPPDATA", Path.home())) / "MathAtlas" / "https"))
PUBLIC = FOLDER / "family-root.cer"


class FamilyServer(ThreadingHTTPServer):
    tls = None
    # A parent and student can open separate pages, each with parallel asset requests.
    request_queue_size = 64

    def handle_error(self, request, client_address):
        # Navigation or closing the tab may cancel a pending response.
        if isinstance(sys.exc_info()[1], (BrokenPipeError, ConnectionAbortedError, ConnectionResetError)):
            return
        super().handle_error(request, client_address)

    def finish_request(self, request, client_address):
        if self.tls:
            request.settimeout(10)
            if request.recv(1, socket.MSG_PEEK) == b"\x16":
                try:
                    with self.tls.wrap_socket(request, server_side=True) as secure:
                        secure.settimeout(120)
                        return super().finish_request(secure, client_address)
                except (ssl.SSLError, ConnectionError, TimeoutError):
                    return
            request.settimeout(120)
        return super().finish_request(request, client_address)


def context():
    if not PUBLIC.is_file():
        return None
    result = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    result.minimum_version = ssl.TLSVersion.TLSv1_2
    result.load_cert_chain(FOLDER / "server.pem", FOLDER / "server-key.pem")
    return result


def provision(address):
    import datetime
    import ipaddress
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID
    ip = ipaddress.IPv4Address(address)
    FOLDER.mkdir(parents=True, exist_ok=True)
    if PUBLIC.exists():
        raise SystemExit("已有家庭证书。如需更换，请先备份并移走 https 目录。")
    now = datetime.datetime.now(datetime.timezone.utc)
    ca_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    def name(value):
        return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, value)])
    def certificate(subject, public_key):
        return (x509.CertificateBuilder().subject_name(subject).public_key(public_key)
                .serial_number(x509.random_serial_number()).not_valid_before(now-datetime.timedelta(days=1))
                .not_valid_after(now+datetime.timedelta(days=360)))
    root = name("Math Atlas Family " + str(ip))
    ca = (certificate(root, ca_key.public_key()).issuer_name(root)
          .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
          .add_extension(x509.KeyUsage(False,False,False,False,False,True,True,False,False), critical=True)
          .add_extension(x509.SubjectKeyIdentifier.from_public_key(ca_key.public_key()),critical=False)
          .sign(ca_key, hashes.SHA256()))
    cert = (certificate(name(str(ip)),key.public_key()).issuer_name(root)
            .add_extension(x509.BasicConstraints(ca=False,path_length=None),critical=True)
            .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ip),x509.IPAddress(ipaddress.ip_address("127.0.0.1")),
                                                       x509.DNSName("localhost")]),critical=False)
            .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]),critical=False)
            .add_extension(x509.KeyUsage(True,False,True,False,False,False,False,False,False),critical=True)
            .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()),critical=False)
            .sign(ca_key,hashes.SHA256()))
    # Keep only the leaf key. This CA can never issue another certificate.
    (FOLDER/"server-key.pem").write_bytes(key.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,
                                                            serialization.NoEncryption()))
    (FOLDER/"server.pem").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    PUBLIC.write_bytes(ca.public_bytes(serialization.Encoding.DER))
    print("SHA-256:",ca.fingerprint(hashes.SHA256()).hex().upper())


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("address")
    provision(parser.parse_args().address)
