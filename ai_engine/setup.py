from setuptools import setup, find_packages

setup(
    name="ai_engine",
    version="0.1.0",
    packages=["ai_engine"] + ["ai_engine." + p for p in find_packages(exclude=["tests*"])],
    package_dir={"ai_engine": "."},
    install_requires=["pypdf>=7.3.1,<8.0.0", "python-docx>=1.2.0,<2.0.0"],
)
