cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.10.0"
  sha256 arm:   "0ef8845a022b261ac505a590303f52b00b87e39518bdb8ee79be70bf3e8bd716",
         intel: "65054d70f26e8b4330709b03fbfa1147b03ea16125e860a51dd5c7fca553bbb9"

  url "https://github.com/reynrhq/reynr/releases/download/v#{version}/Reynr_#{version}_#{arch}.dmg"
  name "Reynr"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/reynrhq/reynr"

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
