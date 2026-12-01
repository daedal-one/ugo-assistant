"""Ugo answers only on the local machine: for HTTP requests and for the socket."""


def local_host(host):
    return host.split(":")[0] in {"127.0.0.1", "localhost"}
