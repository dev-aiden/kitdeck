cask "kitdeck" do
  arch arm: "aarch64", intel: "x64"

  version "0.5.5"
  sha256 arm:   "66193979f50e6ffba36ebc0bde3cbe963bc77372ab01696c2a12d2e7e71b6c1c",
         intel: "08886831d749e5ab199c5afeed5a7f37257756cfb79c6d68d52236c235c57fbf"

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
