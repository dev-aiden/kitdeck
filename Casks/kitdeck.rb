cask "kitdeck" do
  arch arm: "aarch64", intel: "x64"

  version "0.5.8"
  sha256 arm:   "6d4cefa4337d1fae6396a0d44f7cb3d7fbd49fbbd8e3cfa9a37023c044f1d090",
         intel: "41c32bbf240c6ae6bea6466c0bc7fd2c4655ebf5988af1198b33e371b68d9845"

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
