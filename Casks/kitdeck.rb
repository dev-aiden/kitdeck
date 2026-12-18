cask "kitdeck" do
  arch arm: "aarch64", intel: "x64"

  version "0.5.0"
  sha256 arm:   "988948a5163e332600714c4771461a8e6e4a939daaaed2271d128987e10e9118",
         intel: "b8dc6a1ba3a6e56dec2e794af450a0d86b4f25a27320d38fc0cf5963b3e7b41b"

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
