cask "kitdeck" do
  arch arm: "aarch64", intel: "x64"

  version "0.4.2"
  sha256 arm:   "225cb90d1bb9207e2f5baa1dcd0b7a0b23ffa4def7ea0ac5a6320ba695c8b730",
         intel: "279b490d2b9773b66c2269993e07af20d416d53ce526f81ba586a2026a617bdc"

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
