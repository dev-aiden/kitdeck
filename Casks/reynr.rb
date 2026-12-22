cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.7.1"
  sha256 arm:   "81b825c81c3b49415fffcfbd057dcfe59ac4223a25a85aec3982b10503ae4d17",
         intel: "21980c6ba092a619e7d0f8700249d049f3e8225309b7500816faaefbb3a2b322"

  url "https://github.com/dev-aiden/reynr/releases/download/v#{version}/Reynr_#{version}_#{arch}.dmg"
  name "Reynr"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/dev-aiden/reynr"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "Reynr.app"

  zap trash: [
    "~/.reynr",
    "~/Library/Application Support/dev.aiden.reynr",
    "~/Library/Caches/dev.aiden.reynr",
    "~/Library/Preferences/dev.aiden.reynr.plist",
  ]
end
