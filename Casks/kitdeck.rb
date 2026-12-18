cask "kitdeck" do
  arch arm: "aarch64", intel: "x64"

  version "0.5.1"
  sha256 arm:   "5f14fa18dd177babcc6c5b7c041a3993606aeeb6dfe5ea02ea10e6d063f91172",
         intel: "2a4383ddc290e61d4a4dce94d785432d924fc72f2d5fdd05d52b50f71383dde1"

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
