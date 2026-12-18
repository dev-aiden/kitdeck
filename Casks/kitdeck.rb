cask "kitdeck" do
  arch arm: "aarch64", intel: "x64"

  version "0.5.4"
  sha256 arm:   "a44c03a05c2c536afc0c3d0ea63cd82b64fefee59fca64715e46171d5665de4b",
         intel: "4baadb4607a69dbd45a72da02049a1858f31d16cde3a265503333e8cc7666c55"

  url "https://github.com/dev-aiden/kitdeck/releases/download/v#{version}/Kitdeck_#{version}_#{arch}.dmg"
  name "Kitdeck"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/dev-aiden/kitdeck"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "Kitdeck.app"

  zap trash: [
    "~/.kitdeck",
    "~/Library/Application Support/dev.aiden.kitdeck",
    "~/Library/Caches/dev.aiden.kitdeck",
    "~/Library/Preferences/dev.aiden.kitdeck.plist",
  ]
end
