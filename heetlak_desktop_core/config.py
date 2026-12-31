import json, os

DEFAULT = {'server_url': 'https://heetlak.haoma.ly'}

def load_settings(path):
    try:
        with open(path, 'r', encoding='utf-8') as f:
            return {**DEFAULT, **json.load(f)}
    except Exception:
        return dict(DEFAULT)

def save_settings(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)