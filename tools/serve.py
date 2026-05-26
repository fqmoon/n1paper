#!/usr/bin/env python3
"""
简单的HTTP服务器，用于测试WebGPU项目
支持WebAssembly MIME类型
"""

import http.server
import socketserver
import os
import ssl
import sys
from pathlib import Path

class WebGPUHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        # 添加必要的CORS头
        self.send_header('Cross-Origin-Embedder-Policy', 'require-corp')
        self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        super().end_headers()

    def guess_type(self, path):
        # 确保WASM文件有正确的MIME类型
        if path.endswith('.wasm'):
            return 'application/wasm'
        return super().guess_type(path)

class ReuseAddressTCPServer(socketserver.TCPServer):
    """自定义TCPServer，支持端口立即复用"""
    allow_reuse_address = True

def run_server(port=8080, directory=None, certfile=None):
    if directory:
        os.chdir(directory)
    
    # 检查目录是否存在
    if not os.path.exists('.'):
        print(f"错误: 目录 '{directory}' 不存在")
        return False
    
    Handler = WebGPUHTTPRequestHandler
    
    try:
        with ReuseAddressTCPServer(("", port), Handler) as httpd:
            if certfile:
                context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
                context.load_cert_chain(certfile)
                httpd.socket = context.wrap_socket(httpd.socket, server_side=True)
                print(f"服务器运行在 https://localhost:{port}")
            else:
                print(f"服务器运行在 http://localhost:{port}")
            print(f"服务目录: {os.getcwd()}")
            print("按 Ctrl+C 停止服务器")
            httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n服务器已停止")
    except OSError as e:
        if e.errno == 48:  # Address already in use
            print(f"错误: 端口 {port} 已被占用")
            return False
        else:
            print(f"错误: {e}")
            return False
    
    return True

if __name__ == "__main__":
    import argparse
    
    parser = argparse.ArgumentParser(description='WebGPU项目HTTP服务器')
    parser.add_argument('--port', type=int, default=8080, help='服务器端口 (默认: 8080)')
    parser.add_argument('--dir', type=str, default='./dist', help='服务目录 (默认: dist)')
    parser.add_argument('--ssl', type=str, help='SSL证书文件路径 (例如: cert.pem)')
    
    args = parser.parse_args()
    
    # 如果指定了目录，切换到该目录
    if args.dir:
        if not os.path.exists(args.dir):
            print(f"错误: 目录 '{args.dir}' 不存在")
            sys.exit(1)
        os.chdir(args.dir)
    
    success = run_server(args.port, certfile=args.ssl)
    sys.exit(0 if success else 1)
